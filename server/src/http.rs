//! Around every request: connections and their limits, who is asking from where, one log line, the headers every answer
//! has. What a request does is the modules' own.

use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::{ConnectInfo, FromRequestParts, MatchedPath, Request, State};
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::middleware::{from_fn, from_fn_with_state, Next};
use axum::response::{IntoResponse, Response};
use axum::Router;
use hyper_util::rt::{TokioIo, TokioTimer};
use hyper_util::service::TowerToHyperService;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpListener;
use tokio::sync::Semaphore;
use tower_http::catch_panic::CatchPanicLayer;
use tower_http::timeout::RequestBodyTimeoutLayer;

use crate::api::ApiError;
use crate::state::AppState;
use crate::tls::Tls;

const MAX_CONNECTIONS: usize = 2048;
/// From connecting to the last header, and the TLS handshake before it.
const HEAD_TIMEOUT: Duration = Duration::from_secs(15);
/// Between two pieces of a request's body.
const BODY_TIMEOUT: Duration = Duration::from_secs(30);

/// All of a request's body, however steadily it comes.
const WHOLE_BODY_TIMEOUT: Duration = Duration::from_secs(60);
/// The largest body, for everything but [`LONG_BODIES`]: strangers may send these.
const MAX_BODY: usize = 64 << 10;
/// Routes with bodies of any size a limit of their own allows. They ask who is asking once more when the body is there.
const LONG_BODIES: [&str; 10] = [
    "/api/call/{command}",
    "/planner/v1/write",
    "/api/assets/collections/{collection}/files",
    "/api/assets/collections/{collection}/batch",
    "/api/assets/collections/{collection}/folders",
    "/api/assets/collections/{collection}/move",
    "/api/assets/collections/{collection}/delete",
    "/api/assets/collections/{collection}/restore",
    "/api/assets/entries/{entry}/look",
    "/api/assets/uploads/{upload}",
];

/// Every route of the server.
pub fn router(state: AppState) -> Router {
    Router::new()
        .merge(crate::auth::router())
        .merge(crate::github::router())
        .merge(crate::oidc::router())
        .merge(crate::lore::router())
        .merge(crate::planner::router())
        .merge(crate::assets::router())
        .merge(crate::envs::router())
        .merge(crate::backup::router())
        .merge(crate::server::router())
        .merge(crate::updates::router())
        .fallback(crate::web::serve)
        .layer(from_fn(whole_body))
        .layer(RequestBodyTimeoutLayer::new(BODY_TIMEOUT))
        .layer(CatchPanicLayer::custom(|_| ApiError::internal().into_response()))
        .layer(from_fn_with_state(state.clone(), around))
        .with_state(state)
}

/// The address a request came from; behind a proxy, the one the proxy names. For limits on tries, never for trust.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ClientIp(pub IpAddr);

impl<S: Send + Sync> FromRequestParts<S> for ClientIp {
    type Rejection = Infallible;
    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Infallible> {
        Ok(parts.extensions.get::<Self>().copied().unwrap_or(Self(IpAddr::from([0, 0, 0, 0]))))
    }
}

/// The last address in `X-Forwarded-For`: the one the proxy in front added itself. Those before it are the visitor's say.
fn forwarded(headers: &HeaderMap) -> Option<IpAddr> {
    let last = headers.get_all("x-forwarded-for").iter().next_back()?.to_str().ok()?.rsplit(',').next()?.trim();
    last.parse().ok().or_else(|| last.parse::<SocketAddr>().ok().map(|a| a.ip()))
}

/// Whether a request's `Origin` is this server's own page. A missing one is not.
pub fn same_origin(headers: &HeaderMap, public_url: &str) -> bool {
    headers.get(header::ORIGIN).is_some_and(|o| o.as_bytes() == public_url.as_bytes())
}

/// Read a request's body before anyone looks at who sent it. Otherwise someone could open requests, hold their bodies back
/// and finish them after being removed: who they are is asked when the head arrives.
async fn whole_body(request: Request, next: Next) -> Response {
    let route = request.extensions().get::<MatchedPath>().map_or("", MatchedPath::as_str);
    if LONG_BODIES.contains(&route) {
        return next.run(request).await;
    }
    let (parts, body) = request.into_parts();
    match tokio::time::timeout(WHOLE_BODY_TIMEOUT, axum::body::to_bytes(body, MAX_BODY)).await {
        Ok(Ok(body)) => next.run(Request::from_parts(parts, axum::body::Body::from(body))).await,
        Ok(Err(e)) if std::error::Error::source(&e).is_some_and(|e| e.is::<http_body_util::LengthLimitError>()) => {
            ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", "That is more than Mango Cloud takes at once.").into_response()
        }
        Ok(Err(_)) => ApiError::invalid("The request did not arrive whole.").into_response(),
        Err(_) => ApiError::new(StatusCode::REQUEST_TIMEOUT, "too_slow", "The request took too long to arrive.").into_response(),
    }
}

async fn around(State(state): State<AppState>, mut request: Request, next: Next) -> Response {
    let started = Instant::now();
    let peer = request.extensions().get::<ClientIp>().copied();
    if state.config.behind_proxy {
        if let Some(ip) = forwarded(request.headers()) {
            request.extensions_mut().insert(ClientIp(ip));
            // The visitor's, for whoever takes the address this way.
            request.extensions_mut().insert(ConnectInfo(SocketAddr::new(ip, 0)));
        }
    }
    let ip = request.extensions().get::<ClientIp>().copied().or(peer);
    let method = request.method().clone();
    // The route as it is written in the code, never as it was asked: paths hold codes and ids, queries hold tokens.
    let route = request.extensions().get::<MatchedPath>().map_or("(page)", MatchedPath::as_str).to_string();

    let mut response = next.run(request).await;
    headers(response.headers_mut(), state.config.is_https());
    println!(
        "{} {method} {route} {} {}ms",
        ip.map_or("-".into(), |i| i.0.to_canonical().to_string()),
        response.status().as_u16(),
        started.elapsed().as_millis()
    );
    response
}

/// What an answer may not leave out. A page that needs something else has set its own already.
fn headers(to: &mut HeaderMap, https: bool) {
    let mut default = |name: HeaderName, value: &'static str| {
        to.entry(name).or_insert(HeaderValue::from_static(value));
    };
    default(header::CACHE_CONTROL, "no-store");
    default(header::CONTENT_SECURITY_POLICY, "default-src 'none'; frame-ancestors 'none'");
    default(header::X_CONTENT_TYPE_OPTIONS, "nosniff");
    default(header::X_FRAME_OPTIONS, "DENY");
    default(header::REFERRER_POLICY, "no-referrer");
    default(HeaderName::from_static("cross-origin-opener-policy"), "same-origin");
    if https {
        default(header::STRICT_TRANSPORT_SECURITY, "max-age=31536000");
    }
}

/// Answer connections until the server stops, then let the ones under way finish.
pub async fn serve(listener: TcpListener, tls: Option<Tls>, state: AppState, router: Router) {
    let room = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    loop {
        let permit = tokio::select! {
            () = state.shutdown.cancelled() => return,
            permit = room.clone().acquire_owned() => permit.expect("never closed"),
        };
        let accepted = tokio::select! {
            () = state.shutdown.cancelled() => return,
            accepted = listener.accept() => accepted,
        };
        let (tcp, from) = match accepted {
            Ok(connection) => connection,
            Err(e) => {
                // Out of file handles, most likely: give others time to close theirs.
                eprintln!("Could not take a connection: {e}");
                tokio::time::sleep(Duration::from_millis(200)).await;
                continue;
            }
        };
        let _ = tcp.set_nodelay(true);
        let (tls, router, stop) = (tls.clone(), router.clone(), state.shutdown.clone());
        state.tasks.spawn(async move {
            let _permit = permit;
            match tls {
                None => connection(tcp, from, router, stop).await,
                Some(tls) => {
                    // Failed handshakes are the internet's noise: not logged.
                    if let Ok(Ok(Some(stream))) = tokio::time::timeout(HEAD_TIMEOUT, tls.accept(tcp)).await {
                        connection(stream, from, router, stop).await;
                    }
                }
            }
        });
    }
}

async fn connection<S>(stream: S, from: SocketAddr, router: Router, stop: tokio_util::sync::CancellationToken)
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let service = tower::service_fn(move |request: hyper::Request<hyper::body::Incoming>| {
        let mut request = request.map(axum::body::Body::new);
        request.extensions_mut().insert(ClientIp(from.ip().to_canonical()));
        request.extensions_mut().insert(ConnectInfo(from));
        tower::ServiceExt::oneshot(router.clone(), request)
    });
    let conn = hyper::server::conn::http1::Builder::new()
        .timer(TokioTimer::new())
        .header_read_timeout(HEAD_TIMEOUT)
        .serve_connection(TokioIo::new(stream), TowerToHyperService::new(service))
        .with_upgrades();
    tokio::pin!(conn);
    tokio::select! {
        _ = conn.as_mut() => {}
        () = stop.cancelled() => {
            conn.as_mut().graceful_shutdown();
            let _ = tokio::time::timeout(Duration::from_secs(15), conn).await;
        }
    }
}

/// `404` as the API answers it.
pub fn not_found() -> Response {
    ApiError::new(StatusCode::NOT_FOUND, "not_found", "There is nothing at this address.").into_response()
}

/// [`not_found`] as a handler.
pub async fn not_found_async() -> Response {
    not_found()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_proxys_own_word_counts() {
        let mut h = HeaderMap::new();
        assert_eq!(forwarded(&h), None);
        h.append("x-forwarded-for", HeaderValue::from_static("1.1.1.1, 2.2.2.2"));
        assert_eq!(forwarded(&h), Some(IpAddr::from([2, 2, 2, 2])));
        h.append("x-forwarded-for", HeaderValue::from_static("nonsense"));
        assert_eq!(forwarded(&h), None);
    }

    #[test]
    fn an_origin_must_be_there_and_ours() {
        let ours = "https://mango.example.com";
        let mut h = HeaderMap::new();
        assert!(!same_origin(&h, ours));
        for (origin, ok) in [(ours, true), ("null", false), ("https://mango.example.com.evil.test", false), ("http://mango.example.com", false)] {
            h.insert(header::ORIGIN, HeaderValue::from_static(origin));
            assert_eq!(same_origin(&h, ours), ok, "{origin}");
        }
    }

    /// Send a request's head, take its sender's rights away, then send its body. The answer's status.
    async fn held(s: &crate::testing::Server, who: &crate::testing::As, method: &str, path: &str, text: String, meanwhile: impl FnOnce()) -> u16 {
        let (send, rest) = tokio::sync::oneshot::channel::<String>();
        let stream = axum::body::Body::from_stream(futures_util::stream::once(rest));
        let answer = s.send(who, method, path, stream);
        let later = async {
            // Long enough for whatever looks at the head alone.
            tokio::time::sleep(Duration::from_millis(150)).await;
            meanwhile();
            let _ = send.send(text);
        };
        tokio::join!(answer, later).0.status().as_u16()
    }

    #[tokio::test]
    async fn strangers_send_little() {
        let s = crate::testing::Server::new();
        let long = format!(r#"{{"handle":"{}"}}"#, "x".repeat(MAX_BODY));
        let (status, answer) = s.ask(&crate::testing::As::Nobody, "POST", "/api/login", long).await;
        assert_eq!((status.as_u16(), answer["error"]["code"].as_str()), (413, Some("too_large")));
    }

    #[tokio::test]
    async fn a_request_held_back_does_not_outlive_its_senders_rights() {
        use crate::testing::{As, Server};
        let s = Server::new();
        let invites = || s.state.db.blocking(|c| c.query_row("SELECT count(*) FROM invites", [], |r| r.get::<_, i64>(0)).map_err(|e| e.to_string())).unwrap();
        let mut answers = Vec::new();
        for (n, (method, path, body)) in [
            ("POST", "/api/invites", r#"{"role":"admin","expiresInDays":7}"#),
            ("PATCH", "/api/people/per_eve0", r#"{"role":"admin"}"#),
            ("POST", "/api/call/env_hosts", "{}"),
            ("PUT", "/api/sync/envs/a", r#"{"base":0,"data":{"kind":"incus","name":"a","ssh":"a.example.com"}}"#),
        ]
        .into_iter()
        .enumerate()
        {
            let eve = s.person(&format!("eve{n}"), "Eve", "admin");
            let who = s.browser(&eve);
            let demoted = || s.sql("UPDATE people SET role = 'member' WHERE id = ?1", &[&eve]);
            answers.push((path, held(&s, &who, method, path, body.into(), demoted).await));
        }

        let mia = s.person("mia", "Mia", "member");
        s.device(&mia, "dev_mia", None);
        s.sql("INSERT INTO planner_tokens (hash, device_id, person_id, created_at) VALUES (?1, 'dev_mia', ?2, 1)", &[&crate::auth::hash("mgp_x"), &mia]);
        let write = r#"{"mutationId":"m","ops":[]}"#.to_string();
        let revoked = || s.sql("DELETE FROM planner_tokens", &[]);
        answers.push(("write", held(&s, &As::Token("mgp_x".into()), "POST", "/planner/v1/write", write, revoked).await));

        s.sql("INSERT INTO asset_tokens (hash, device_id, person_id, created_at) VALUES (?1, 'dev_mia', ?2, 1)", &[&crate::auth::hash("mga_x"), &mia]);
        let plugin = As::Token("mga_x".into());
        let (_, made) = s.ask(&plugin, "POST", "/api/assets/collections", r#"{"name":"Props"}"#).await;
        let props = format!("/api/assets/collections/{}", made["id"].as_str().unwrap());
        let out = || s.sql("UPDATE asset_people SET access = 'view'", &[]);
        answers.push(("file", held(&s, &plugin, "PUT", &format!("{props}/files?name=a.png"), "bytes".into(), out).await));
        let revoked = || s.sql("DELETE FROM asset_tokens", &[]);
        answers.push(("delete", held(&s, &plugin, "POST", &format!("{props}/delete"), r#"{"ids":[]}"#.into(), revoked).await));

        let refused = [
            ("/api/invites", 403),
            ("/api/people/per_eve0", 403),
            ("/api/call/env_hosts", 401),
            ("/api/sync/envs/a", 403),
            ("write", 401),
            ("file", 403),
            ("delete", 401),
        ];
        assert_eq!((answers, invites()), (refused.to_vec(), 0));
    }
}
