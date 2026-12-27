//! A Lore server that says what a test wants, for what Epic's own does not do on demand.

use std::convert::Infallible;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

use axum::body::Body;
use axum::http::{HeaderMap, HeaderValue, Request, Response};
use base64::Engine;
use bytes::{BufMut, Bytes, BytesMut};
use futures_util::Stream;
use http_body_util::{BodyExt, StreamBody};
use hyper::body::Frame;
use hyper_util::rt::{TokioExecutor, TokioIo};
use prost::Message;

use super::super::content::tests::Store;
use super::super::wire::{self, call};
use super::*;

type Answer = Result<std::pin::Pin<Box<dyn Stream<Item = Bytes> + Send>>, (u32, &'static str)>;

fn some<M: Message + 'static>(messages: Vec<M>) -> Answer {
    many(messages.into_iter())
}

fn many<M: Message + 'static>(messages: impl Iterator<Item = M> + Send + 'static) -> Answer {
    Ok(Box::pin(futures_util::stream::iter(messages.map(|m| m.encode_to_vec().into()))))
}

/// One gRPC message as it is sent: not packed, and its length.
fn framed(message: Bytes) -> Bytes {
    let mut out = BytesMut::new();
    out.put_u8(0);
    out.put_u32(message.len() as u32);
    out.extend_from_slice(&message);
    out.freeze()
}

fn messages<M: Message + Default>(mut body: Bytes) -> Vec<M> {
    let mut all = Vec::new();
    while body.len() >= 5 {
        let len = u32::from_be_bytes(body[1..5].try_into().unwrap()) as usize;
        all.push(M::decode(&body[5..5 + len]).unwrap());
        body = body.split_off(5 + len);
    }
    all
}

/// Listens, and makes `s` believe that this is its Lore server.
async fn serve(s: &Server, answer: impl Fn(&str, &HeaderMap, Bytes) -> Answer + Send + Sync + 'static) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    s.state.lore.change(|l| (l.state, l.port, l.started_at) = (crate::lore::LoreState::Running, port, Some(1)));
    let answer = Arc::new(answer);
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            let answer = answer.clone();
            let service = hyper::service::service_fn(move |request: Request<hyper::body::Incoming>| {
                let answer = answer.clone();
                async move {
                    let (head, body) = request.into_parts();
                    let body = body.collect().await.unwrap().to_bytes();
                    let mut end = HeaderMap::new();
                    let messages = match answer(head.uri.path(), &head.headers, body) {
                        Ok(messages) => {
                            end.insert("grpc-status", HeaderValue::from_static("0"));
                            messages
                        }
                        Err((code, message)) => {
                            end.insert("grpc-status", code.into());
                            end.insert("grpc-message", HeaderValue::from_static(message));
                            Box::pin(futures_util::stream::empty())
                        }
                    };
                    let frames = messages.map(|m| Frame::data(framed(m))).chain(futures_util::stream::iter([Frame::trailers(end)]));
                    let body = Body::new(StreamBody::new(frames.map(Ok::<_, Infallible>)));
                    Ok::<_, Infallible>(Response::builder().header("content-type", "application/grpc").body(body).unwrap())
                }
            });
            tokio::spawn(hyper::server::conn::http2::Builder::new(TokioExecutor::new()).serve_connection(TokioIo::new(tcp), service));
        }
    });
}

fn id(n: u8) -> Bytes {
    vec![n; 16].into()
}
fn sig(n: u8) -> Bytes {
    vec![n; 32].into()
}

/// A repository whose newest revision is number 9, whose parent is 8 and so on; what else is asked, `more` answers.
fn game(more: impl Fn(&str, Bytes) -> Answer) -> impl Fn(&str, &HeaderMap, Bytes) -> Answer {
    move |path, _, body| match path {
        call::REPOSITORY => {
            let record = wire::Repository { id: id(1), name: "game".into(), default_branch_id: id(2), ..Default::default() };
            some(vec![wire::OneRepository { repository: Some(record) }])
        }
        call::BRANCH => some(vec![wire::OneBranch { branch: Some(wire::Branch { id: id(2), name: "main".into(), latest: sig(9), ..Default::default() }) }]),
        call::REVISION => {
            let n = messages::<wire::BySignature>(body)[0].signature.clone().unwrap()[0];
            let parent = (n > 1).then(|| wire::Parent { signature: sig(n - 1) });
            some(vec![wire::OneRevision {
                revision: Some(wire::Revision { signature: sig(n), number: n.into(), message: format!("n{n}"), created_by: "ada".into(), parent, ..Default::default() }),
            }])
        }
        _ => more(path, body),
    }
}

fn at(rest: &str) -> String {
    format!("/api/lore/repos/{}{rest}", "01".repeat(16))
}

#[tokio::test]
async fn a_page_with_newer_revisions_is_trimmed() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "member"));
    // Pages of three, as a server that keeps them ready has: 9 8 7, 6 5 4, 3 2 1.
    serve(&s, game(|path, body| {
        assert_eq!(path, call::REVISIONS);
        let n = messages::<wire::BySignature>(body)[0].signature.clone().unwrap()[0];
        let top = n.div_ceil(3) * 3;
        let items = (0..3).map(|i| wire::RevisionItem { number: (top - i).into(), signature: sig(top - i) }).collect();
        some(vec![wire::Revisions { items, older: (top > 3).then(|| sig(top - 3)) }])
    }))
    .await;
    let (_, h) = s.ask(&ada, "GET", &at(&format!("/history?before={}", "05".repeat(32))), "").await;
    assert_eq!((column(&h["revisions"], "message"), h["next"].is_null()), (vec!["n5", "n4", "n3", "n2", "n1"], true));
    assert_eq!(h["revisions"][0]["by"], json!({ "handle": "ada", "name": "Ada" }));

    let caller = crate::auth::tests::caller(&s, &ada).await;
    let repo = open(&s.state, caller, &"01".repeat(16)).await.unwrap();
    for (from, most, count, next) in [(8, 1, 1, Some(7)), (8, 2, 2, Some(6)), (9, 3, 3, Some(6)), (9, 4, 4, Some(5)), (2, 2, 2, None), (2, 9, 2, None)] {
        let (found, then) = repo.back_from([from; 32], most).await.unwrap();
        assert_eq!((found.len(), found[0][0], then.map(|t| t[0])), (count, from, next), "{most} from {from}");
    }
}

#[tokio::test]
async fn it_is_asked_as_the_person_and_for_reading_only() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "admin"));
    let seen: Arc<Mutex<Vec<(String, HeaderMap)>>> = Arc::default();
    let kept = seen.clone();
    let game = game(|_, _| some(Vec::<wire::OneBranch>::new()));
    serve(&s, move |path, headers, body| {
        kept.lock().unwrap().push((path.into(), headers.clone()));
        game(path, headers, body)
    })
    .await;
    s.ask(&ada, "GET", &at(""), "").await;
    let seen = seen.lock().unwrap();
    let branches = seen.iter().find(|s| s.0 == call::BRANCHES).expect("asked for the branches");
    assert_eq!(branches.1["lore-partition-bin"].to_str().unwrap().trim_end_matches('='), "AQEBAQEBAQEBAQEBAQEBAQ");
    let token = branches.1["authorization"].to_str().unwrap().strip_prefix("Bearer ").unwrap();
    let claims = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(token.split('.').nth(1).unwrap()).unwrap();
    let claims: Value = serde_json::from_slice(&claims).unwrap();
    assert_eq!((claims["sub"].as_str(), claims["identity"].as_str(), &claims["lore"]), (Some("per_ada"), Some("ada"), &json!([])));
    assert_eq!(claims["exp"].as_i64().unwrap() - claims["iat"].as_i64().unwrap(), 60);
}

#[tokio::test]
async fn refusals_have_our_words() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "member"));
    let code = Arc::new(AtomicUsize::new(0));
    let now = code.clone();
    serve(&s, move |_, _, _| Err((now.load(Ordering::Relaxed) as u32, "/var/secret broke"))).await;
    for (grpc, status, ours) in [(5, 404, "no_repo"), (7, 404, "no_repo"), (4, 504, "lore_slow"), (8, 504, "lore_slow"), (14, 503, "lore_off"), (13, 500, "internal"), (16, 500, "internal")] {
        code.store(grpc, Ordering::Relaxed);
        let (got, answer) = s.ask(&ada, "GET", &at("/tree"), "").await;
        assert_eq!((got.as_u16(), answer["error"]["code"].as_str()), (status, Some(ours)), "{grpc}");
        assert!(!answer.to_string().contains("secret"));
    }
    // Nobody there any more, though the supervisor has not noticed.
    s.state.lore.change(|l| l.port = 1);
    assert_eq!(s.ask(&ada, "GET", &at("/tree"), "").await.0, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn a_huge_folder_is_not_read_to_its_end() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "member"));
    let sent = Arc::new(AtomicUsize::new(0));
    let count = sent.clone();
    serve(&s, game(move |_, _| {
        let count = count.clone();
        many((0..10_000_000).map(move |n| {
            count.fetch_add(1, Ordering::Relaxed);
            wire::TreeItem { node: Some(wire::Node { path: format!("{n}"), kind: wire::FILE, ..Default::default() }), ..Default::default() }
        }))
    }))
    .await;
    let (_, tree) = s.ask(&ada, "GET", &at("/tree"), "").await;
    assert_eq!((tree["entries"].as_array().unwrap().len(), tree["more"].as_bool()), (2000, Some(true)));
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(sent.load(Ordering::Relaxed) < 500_000, "{}", sent.load(Ordering::Relaxed));
}

#[tokio::test]
async fn a_download_that_breaks_off_is_an_error() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "member"));
    let mut store = Store::default();
    let mut list: Vec<_> = (0..40u64).map(|n| (store.add(0, 1000, vec![n as u8; 1000]), n * 1000)).collect();
    let whole = store.list(40_000, &list);
    list[30].0 = [0xee; 32];
    let holed = store.list(40_000, &list);
    serve(&s, game(move |path, body| match path {
        call::TREE => {
            let node = |name: &str, hash: Sig| wire::Node {
                path: name.into(),
                kind: wire::FILE,
                size: 40_000,
                address: Some(wire::Address { hash: hash.to_vec().into(), context: id(3) }),
                ..Default::default()
            };
            some(vec![node("whole", whole), node("holed", holed)].into_iter().map(|n| wire::TreeItem { node: Some(n), ..Default::default() }).collect())
        }
        call::CONTENT => {
            let asked = messages::<wire::Address>(body);
            let answers = asked.into_iter().rev().map(|a| match store.pieces.get(&a.hash[..]) {
                Some(p) => wire::Content {
                    fragment: Some(wire::Fragment { flags: p.flags, size_payload: p.payload.len() as u32, size_content: p.size }),
                    payload: p.payload.clone(),
                    address: Some(a),
                    status: None,
                },
                None => wire::Content { address: Some(a), status: Some(wire::ItemStatus { code: 5, message: "none".into() }), ..Default::default() },
            });
            some(answers.collect())
        }
        _ => Err((12, "unknown")),
    }))
    .await;
    let download = async |name: &str| {
        let answer = s.send(&ada, "GET", &at(&format!("/raw?path={name}&download=1")), "").await;
        assert_eq!((answer.status(), answer.headers()[header::CONTENT_LENGTH].to_str().unwrap()), (StatusCode::OK, "40000"));
        axum::body::to_bytes(answer.into_body(), usize::MAX).await
    };
    let bytes = download("whole").await.unwrap();
    assert!(bytes.len() == 40_000 && (0..40).all(|n| bytes[n * 1000 + 999] == n as u8));
    assert!(download("holed").await.is_err());
}

#[tokio::test]
async fn waiting_downloads_do_not_hold_up_the_rest() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "member"));
    serve(&s, game(|_, _| some(Vec::<wire::TreeItem>::new()))).await;
    let _all = s.state.lore.0.browse.downloads.clone().acquire_many_owned(DOWNLOADS_AT_ONCE as u32).await.unwrap();
    let path = at("/raw?path=a");
    let waiting = futures_util::future::join_all((0..REQUESTS_AT_ONCE + 1).map(|_| s.ask(&ada, "GET", &path, "")));
    let other = async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        tokio::time::timeout(Duration::from_secs(5), s.ask(&ada, "GET", &at("/tree"), "")).await
    };
    tokio::select! {
        _ = waiting => panic!("there was no room for them"),
        answer = other => assert_eq!(answer.expect("its turn").0, StatusCode::OK),
    }
}

#[tokio::test]
async fn one_lost_revision_does_not_hide_the_rest() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "member"));
    let game = game(|path, _| match path {
        call::REPOSITORIES => {
            let record = wire::Repository { id: id(1), name: "game".into(), default_branch_id: id(2), ..Default::default() };
            some(vec![wire::OneRepository { repository: Some(record) }])
        }
        // Not the default one, which must be asked for by itself; and this one's newest is lost.
        call::BRANCHES => some(vec![wire::OneBranch { branch: Some(wire::Branch { id: id(4), name: "lost".into(), latest: sig(7), ..Default::default() }) }]),
        _ => Err((12, "unknown")),
    });
    serve(&s, move |path, headers, body| match path {
        call::REVISION if messages::<wire::BySignature>(body.clone())[0].signature == Some(sig(7)) => Err((5, "none")),
        _ => game(path, headers, body),
    })
    .await;
    let (status, all) = s.ask(&ada, "GET", "/api/lore/repos", "").await;
    assert_eq!((status, all["repos"][0]["latest"]["message"].as_str()), (StatusCode::OK, Some("n9")));
    assert_eq!(all["recent"].as_array().unwrap().iter().map(|r| r["revision"]["message"].as_str().unwrap()).collect::<Vec<_>>(), ["n9", "n8"]);
    let (_, one) = s.ask(&ada, "GET", &at(""), "").await;
    assert_eq!((column(&one["branches"], "name"), one["branches"][1]["latest"].is_null()), (vec!["main", "lost"], true));
}

#[tokio::test]
async fn half_an_answer_is_not_kept() {
    let s = Server::new();
    let ada = s.browser(&s.person("ada", "Ada", "member"));
    let broken = Arc::new(AtomicUsize::new(1));
    let now = broken.clone();
    let game = game(|_, _| {
        let revision = wire::Revision { signature: sig(5), committed_by: "someone".into(), ..Default::default() };
        let known = wire::TreeItem { revision: Some(wire::TreeRevision { index: 1, revision: Some(revision), partition: 0 }), ..Default::default() };
        let node = |path: String, last_revision| wire::TreeItem { node: Some(wire::Node { path, kind: wire::FILE, last_revision, ..Default::default() }), ..Default::default() };
        some(vec![known, node("a".into(), 1), node("unknown".into(), 0), node("x".repeat(MAX_PATH + 1), 1)])
    });
    serve(&s, move |path, headers, body| match path {
        call::REVISION if now.load(Ordering::Relaxed) == 1 && messages::<wire::BySignature>(body.clone())[0].signature == Some(sig(5)) => Err((13, "broke")),
        _ => game(path, headers, body),
    })
    .await;
    let caller = crate::auth::tests::caller(&s, &ada).await;
    let repo = open(&s.state, caller, &"01".repeat(16)).await.unwrap();
    for (state, by) in [(1, "someone"), (0, "ada")] {
        broken.store(state, Ordering::Relaxed);
        assert_eq!(repo.entry([9; 32], "a").await.unwrap().unwrap().last.as_ref().unwrap().by, by);
        let folder = repo.folder([9; 32], "").await.unwrap();
        assert_eq!((folder.entries.len(), folder.more, folder.entries[0].last.as_ref().unwrap().by.as_str()), (2, true, by));
    }
    // It is there, though nobody knows since when.
    let (status, history) = s.ask(&ada, "GET", &at("/history?path=unknown"), "").await;
    assert_eq!((status, history), (StatusCode::OK, json!({ "revisions": [], "next": null })));
}
