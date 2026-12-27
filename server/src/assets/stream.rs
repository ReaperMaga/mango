//! The event stream (`GET /api/assets/events`). It says that something changed, never what: whoever hears it asks, and is
//! answered what they may see then.

use std::collections::HashSet;
use std::convert::Infallible;
use std::time::Duration;

use axum::body::Body;
use axum::extract::State;
use axum::http::{header, HeaderName};
use axum::response::{IntoResponse, Response};
use bytes::Bytes;
use serde_json::{json, Value};
use tokio::sync::{broadcast, mpsc};

use super::store::Collection;
use super::{act, hello_of, Asker, Event};
use crate::api::ApiError;
use crate::state::AppState;

/// Often enough that no proxy closes a quiet stream.
const PING: Duration = Duration::from_secs(25);

pub async fn events(State(state): State<AppState>, who: Asker) -> Response {
    // Before the list is read, so nothing is missed between the two.
    let live = state.assets.events.subscribe();
    let (out, mut body) = mpsc::channel::<Bytes>(4);
    let mut stream = Stream { state, who, out, seen: Vec::new(), ids: HashSet::new() };
    tokio::spawn(async move {
        let (stop, gone) = (stream.state.shutdown.clone(), stream.out.clone());
        tokio::select! {
            () = stop.cancelled() => {}
            // Even when nothing is being sent.
            () = gone.closed() => {}
            _ = stream.follow(live) => {}
        }
    });
    let body = Body::from_stream(futures_util::stream::poll_fn(move |cx| body.poll_recv(cx).map(|b| b.map(Ok::<_, Infallible>))));
    ([(header::CONTENT_TYPE, "text/event-stream"), (HeaderName::from_static("x-accel-buffering"), "no")], body).into_response()
}

/// The other end is gone, or this one can't go on: the stream ends.
struct Ended;
impl<T> From<mpsc::error::SendError<T>> for Ended {
    fn from(_: mpsc::error::SendError<T>) -> Self {
        Self
    }
}
impl From<ApiError> for Ended {
    fn from(_: ApiError) -> Self {
        Self
    }
}

struct Stream {
    state: AppState,
    who: Asker,
    out: mpsc::Sender<Bytes>,
    /// The collections this person is in, without what changes with every write.
    seen: Vec<Collection>,
    ids: HashSet<String>,
}

impl Stream {
    async fn send(&self, event: &str, data: Value) -> Result<(), Ended> {
        Ok(self.out.send(format!("event: {event}\ndata: {data}\n\n").into()).await?)
    }

    /// Read the list again: how far each collection is, and whether anything else about the list is new.
    async fn look(&mut self) -> Result<(bool, Vec<(String, i64)>), Ended> {
        let mut now = act(&self.state, &self.who, |w| Ok(w.collections(None)?)).await?;
        let seqs = now.iter().map(|c| (c.id.clone(), c.seq)).collect();
        for c in &mut now {
            (c.seq, c.updated_at) = (0, 0);
        }
        let changed = now != self.seen;
        if changed {
            self.ids = now.iter().map(|c| c.id.clone()).collect();
            self.seen = now;
        }
        Ok((changed, seqs))
    }

    async fn follow(&mut self, mut live: broadcast::Receiver<Event>) -> Result<(), Ended> {
        let mut ended = self.state.ended.subscribe();
        self.look().await?;
        self.send("hello", hello_of(&self.who.person)).await?;
        let mut ping = tokio::time::interval(PING);
        ping.tick().await;
        loop {
            let quiet = tokio::select! {
                event = live.recv() => match event {
                    Ok(Event::Entries { collection, seq }) => {
                        if self.ids.contains(&collection) {
                            self.send("entries", json!({ "collection": collection, "seq": seq })).await?;
                        }
                        continue;
                    }
                    Ok(Event::Collections) => false,
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        // Too far behind to be told one by one: where everything is by now.
                        live = live.resubscribe();
                        let (_, seqs) = self.look().await?;
                        self.send("collections", json!({})).await?;
                        for (collection, seq) in seqs {
                            self.send("entries", json!({ "collection": collection, "seq": seq })).await?;
                        }
                        continue;
                    }
                    Err(broadcast::error::RecvError::Closed) => return Err(Ended),
                },
                _ = ended.changed() => false,
                _ = ping.tick() => true,
            };
            self.who.check(&self.state).await?;
            if self.look().await?.0 {
                self.send("collections", json!({})).await?;
            }
            if quiet {
                self.out.send(Bytes::from_static(b": ping\n\n")).await?;
            }
        }
    }
}
