//! NVIDIA's Parakeet TDT 0.6B v3 (25 European languages, CC-BY-4.0), run from its int8
//! ONNX files with `rten` (pure Rust, like the rest of voice input).
//!
//! Three models work together: one turns sound into a mel spectrogram, the encoder turns
//! that into one vector per 80 ms, and the decoder walks over those vectors. At each one it
//! says a token (or "nothing here") and how many vectors to skip, which is why it is fast.
//! The model hears the language by itself; it can't be told one.

use std::fs;
use std::path::Path;

use rten::{Model, ModelOptions, NodeId, Value, ValueOrView};
use rten_tensor::prelude::*;
use rten_tensor::{NdTensor, Tensor};

use super::{check_cancelled, trim_silence, AtomicBool, E, SAMPLE_RATE};

/// The languages the model knows, from its model card.
pub const LANGUAGES: [&str; 25] = [
    "bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hr", "hu", "it", "lt", "lv", "mt", "nl", "pl", "pt", "ro", "ru",
    "sk", "sl", "sv", "uk",
];

/// The token that stands for "nothing said here".
const BLANK: &str = "<blk>";
/// Tokens said at one place before moving on anyway, so a confused model can't loop.
const MAX_TOKENS_PER_FRAME: usize = 10;
/// The decoder's memory: layers, batch, size.
const STATE: [usize; 3] = [2, 1, 640];

/// Longest piece handed to the encoder: its memory grows with the square of the length.
const MAX_PIECE: usize = 40 * SAMPLE_RATE;
/// A longer recording is cut at the quietest moment in the last seconds of a piece.
const CUT_WITHIN: usize = 15 * SAMPLE_RATE;

pub struct Parakeet {
    mel: Net<2, 2>,
    encoder: Net<2, 2>,
    decoder: Net<5, 3>,
    vocab: Vec<String>,
    blank: usize,
}

/// A model with the inputs and outputs it is run with.
struct Net<const I: usize, const O: usize> {
    model: Model,
    inputs: [NodeId; I],
    outputs: [NodeId; O],
}

impl<const I: usize, const O: usize> Net<I, O> {
    fn load(path: &Path, inputs: [&str; I], outputs: [&str; O]) -> Result<Self, E> {
        let mut options = ModelOptions::with_all_ops();
        // Repacked weights answer about 9% sooner but take 500 MB more for as long as the model is loaded.
        options.prepack_weights(false);
        // SAFETY: the file is ours (verified on download) and is not modified while mapped.
        let model = unsafe { options.load_mmap(path) }?;
        let (inputs, outputs) = (ids(&model, inputs)?, ids(&model, outputs)?);
        Ok(Self { model, inputs, outputs })
    }

    fn run(&self, values: [ValueOrView; I]) -> Result<[Value; O], E> {
        Ok(self.model.run_n(self.inputs.into_iter().zip(values).collect(), self.outputs, None)?)
    }
}

fn ids<const N: usize>(model: &Model, names: [&str; N]) -> Result<[NodeId; N], E> {
    let found = names.iter().map(|n| model.node_id(n)).collect::<Result<Vec<_>, _>>()?;
    found.try_into().map_err(|_| "the model's inputs and outputs don't match".into())
}

impl Parakeet {
    pub fn load(dir: &Path) -> Result<Self, E> {
        let vocab = read_vocab(&fs::read_to_string(dir.join("vocab.txt"))?)?;
        let blank = vocab.iter().position(|t| t == BLANK).ok_or("vocab.txt has no blank token")?;
        Ok(Self {
            mel: Net::load(&dir.join("nemo128.onnx"), ["waveforms", "waveforms_lens"], ["features", "features_lens"])?,
            encoder: Net::load(&dir.join("encoder-model.int8.onnx"), ["audio_signal", "length"], ["outputs", "encoded_lengths"])?,
            decoder: Net::load(
                &dir.join("decoder_joint-model.int8.onnx"),
                ["encoder_outputs", "targets", "target_length", "input_states_1", "input_states_2"],
                ["outputs", "output_states_1", "output_states_2"],
            )?,
            vocab,
            blank,
        })
    }

    pub fn transcribe(&self, samples: &[f32], cancel: &AtomicBool) -> Result<String, E> {
        let mut texts = Vec::new();
        for piece in pieces(trim_silence(samples)) {
            // A piece of a long recording can be all pause, which invites made-up words.
            let piece = trim_silence(piece);
            if piece.len() < SAMPLE_RATE / 4 {
                continue;
            }
            let text = text_of(&self.vocab, &self.tokens(piece, cancel)?);
            if !text.is_empty() {
                texts.push(text);
            }
        }
        Ok(texts.join(" "))
    }

    fn tokens(&self, samples: &[f32], cancel: &AtomicBool) -> Result<Vec<usize>, E> {
        let wave = NdTensor::from_data([1, samples.len()], samples.to_vec());
        let length = NdTensor::from_data([1], vec![samples.len() as i32]);
        let [features, length] = self.mel.run([wave.view().into(), length.view().into()])?;
        check_cancelled(cancel)?;
        let [encoded, length] = self.encoder.run([features.into(), length.into()])?;

        let encoded: Tensor<f32> = encoded.into_tensor().ok_or("the encoder's answer is not numbers")?;
        let length: Tensor<i32> = length.into_tensor().ok_or("the encoder's length is not a number")?;
        let &[1, size, width] = encoded.shape().as_ref() else { return Err("the encoder's answer has an unknown shape".into()) };
        let frames = length.to_vec().first().map_or(0, |&n| (n.max(0) as usize).min(width));
        let encoded = encoded.to_vec();

        let mut states: [Value; 2] = [NdTensor::<f32, 3>::zeros(STATE).into(), NdTensor::<f32, 3>::zeros(STATE).into()];
        let one = NdTensor::from_data([1], vec![1i32]);
        let (mut at, mut last, mut said_here, mut said) = (0, self.blank, 0, Vec::new());
        while at < frames {
            check_cancelled(cancel)?;
            let frame: Vec<f32> = (0..size).map(|row| encoded[row * width + at]).collect();
            let frame = NdTensor::from_data([1, size, 1], frame);
            let target = NdTensor::from_data([1, 1], vec![last as i32]);
            let [scores, state_1, state_2] =
                self.decoder.run([frame.view().into(), target.view().into(), one.view().into(), (&states[0]).into(), (&states[1]).into()])?;
            let scores = scores.into_tensor::<f32>().ok_or("the decoder's answer is not numbers")?.to_vec();
            // First a score for every token, then one for each number of frames to skip.
            let (tokens, skips) = scores.split_at_checked(self.vocab.len()).ok_or("the decoder's answer is too short")?;
            let (token, skip) = (best(tokens), best(skips));
            if token != self.blank {
                states = [state_1, state_2];
                last = token;
                said.push(token);
                said_here += 1;
            }
            if skip > 0 || token == self.blank || said_here >= MAX_TOKENS_PER_FRAME {
                at += skip.max(1);
                said_here = 0;
            }
        }
        Ok(said)
    }
}

fn best(scores: &[f32]) -> usize {
    scores.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1)).map_or(0, |(i, _)| i)
}

/// `vocab.txt` has a token and its number per line, in order.
fn read_vocab(text: &str) -> Result<Vec<String>, E> {
    text.lines()
        .enumerate()
        .map(|(i, line)| match line.rsplit_once(' ') {
            Some((token, id)) if id.parse() == Ok(i) => Ok(token.to_string()),
            _ => Err(format!("vocab.txt can't be read at line {}", i + 1).into()),
        })
        .collect()
}

/// The words of the given tokens; `▁` starts a word and `<…>` tokens are not text.
fn text_of(vocab: &[String], tokens: &[usize]) -> String {
    let text: String =
        tokens.iter().filter_map(|&t| vocab.get(t)).filter(|t| !(t.starts_with('<') && t.ends_with('>'))).map(String::as_str).collect();
    text.replace('▁', " ").trim().to_string()
}

/// Cuts a long recording into pieces the encoder can take, each cut at a quiet moment.
fn pieces(samples: &[f32]) -> Vec<&[f32]> {
    const WINDOW: usize = SAMPLE_RATE / 5; // 200 ms
    let mut out = Vec::new();
    let mut rest = samples;
    while rest.len() > MAX_PIECE {
        let from = MAX_PIECE - CUT_WITHIN;
        let loudness = |w: &[f32]| w.iter().map(|s| s * s).sum::<f32>();
        let quietest = rest[from..MAX_PIECE]
            .chunks_exact(WINDOW)
            .enumerate()
            .min_by(|a, b| loudness(a.1).total_cmp(&loudness(b.1)))
            .map_or(0, |(i, _)| i);
        let (piece, after) = rest.split_at(from + quietest * WINDOW + WINDOW / 2);
        out.push(piece);
        rest = after;
    }
    out.push(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vocabulary_is_read_in_order() {
        let vocab = read_vocab("<unk> 0\n▁Hal 1\nlo 2\n▁Welt 3\n<blk> 4\n").unwrap();
        assert_eq!(text_of(&vocab, &[1, 2, 0, 3, 4, 99]), "Hallo Welt");
        assert!(read_vocab("<unk> 0\nlo 2\n").is_err());
        assert!(read_vocab("nonumber\n").is_err());
    }

    #[test]
    fn long_recordings_are_cut_where_it_is_quiet() {
        let short = vec![0.1; MAX_PIECE];
        assert_eq!(pieces(&short).len(), 1);

        let mut long = vec![0.1; MAX_PIECE * 2];
        let pause = 30 * SAMPLE_RATE..31 * SAMPLE_RATE;
        long[pause.clone()].fill(0.0);
        let cut = pieces(&long);
        assert!(pause.contains(&cut[0].len()), "cut at {}", cut[0].len());
        assert!(cut.iter().all(|p| p.len() <= MAX_PIECE));
        assert_eq!(cut.iter().map(|p| p.len()).sum::<usize>(), long.len());
    }
}
