//! Where this server is on the internet, and where a name leads.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, UdpSocket};
use std::time::Duration;

use reqwest::Client;
use serde::Deserialize;

const TIMEOUT: Duration = Duration::from_secs(8);

/// Whether the internet can reach an address, as far as the address itself tells.
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let [a, b, c, _] = ip.octets();
            !(ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_documentation() || ip.is_broadcast() || ip.is_multicast())
                // This network, addresses shared behind a provider's NAT (Tailscale's too), protocol assignments, benchmarks, reserved.
                && !(a == 0 || a == 100 && (64..128).contains(&b) || (a, b, c) == (192, 0, 0) || a == 198 && (b == 18 || b == 19) || a >= 240)
        }
        // Global unicast, without the documentation's.
        IpAddr::V6(ip) => ip.segments()[0] & 0xe000 == 0x2000 && !(ip.segments()[0] == 0x2001 && ip.segments()[1] == 0xdb8),
    }
}

/// The address this computer would talk to the internet from. Only the system's routes are looked at: nothing is sent.
fn own(v6: bool) -> Option<IpAddr> {
    let (from, to): (SocketAddr, SocketAddr) = if v6 {
        ((Ipv6Addr::UNSPECIFIED, 0).into(), (Ipv6Addr::new(0x2606, 0x4700, 0x4700, 0, 0, 0, 0, 0x1111), 53).into())
    } else {
        ((Ipv4Addr::UNSPECIFIED, 0).into(), (Ipv4Addr::new(1, 1, 1, 1), 53).into())
    };
    let socket = UdpSocket::bind(from).ok()?;
    socket.connect(to).ok()?;
    socket.local_addr().ok().map(|a| a.ip()).filter(|ip| !ip.is_unspecified() && !ip.is_loopback())
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Here {
    /// What a record should say: IPv4 where there is one.
    pub address: Option<IpAddr>,
    /// Every public address known to be this server's.
    pub all: Vec<IpAddr>,
    /// Its own address, when that is a private one and something in between passes connections on.
    pub behind: Option<IpAddr>,
}

/// The services asked. Others only in tests.
#[derive(Clone)]
pub struct Look {
    pub http: Client,
    /// Says which address a request came from.
    pub trace: String,
    /// Two public resolvers, over HTTPS.
    pub resolvers: Vec<String>,
}

impl Look {
    async fn seen_as(&self) -> Option<IpAddr> {
        let text = self.http.get(&self.trace).timeout(TIMEOUT).send().await.ok()?.error_for_status().ok()?.text().await.ok()?;
        text.lines().find_map(|l| l.strip_prefix("ip=")).and_then(|ip| ip.parse().ok()).filter(|ip| is_public(*ip))
    }

    /// Someone else is only asked when this computer doesn't have a public address itself.
    pub async fn here(&self) -> Here {
        let (v4, v6) = (own(false), own(true));
        let public = |ip: Option<IpAddr>| ip.filter(|ip| is_public(*ip));
        if let Some(address) = public(v4) {
            return Here { address: Some(address), all: [Some(address), public(v6)].into_iter().flatten().collect(), behind: None };
        }
        match self.seen_as().await {
            Some(outside) => {
                Here { address: Some(outside), all: [Some(outside), public(v6)].into_iter().flatten().collect(), behind: v4 }
            }
            None => Here { address: public(v6), all: public(v6).into_iter().collect(), behind: None },
        }
    }

    async fn resolve(&self, resolver: &str, domain: &str) -> Result<Vec<IpAddr>, String> {
        #[derive(Deserialize)]
        struct Answer {
            #[serde(rename = "Status")]
            status: u32,
            #[serde(rename = "Answer", default)]
            answer: Vec<Entry>,
        }
        #[derive(Deserialize)]
        struct Entry {
            data: String,
        }
        let mut all = Vec::new();
        for kind in ["A", "AAAA"] {
            let failed = |e: reqwest::Error| format!("DNS could not be asked: {}", e.without_url());
            let request = self.http.get(format!("{resolver}?name={domain}&type={kind}")).header("accept", "application/dns-json").timeout(TIMEOUT);
            let answer: Answer = request.send().await.and_then(|r| r.error_for_status()).map_err(failed)?.json().await.map_err(failed)?;
            // 3: there is no such name.
            if !matches!(answer.status, 0 | 3) {
                return Err(format!("DNS answered with error {}", answer.status));
            }
            // Names on the way (CNAME) are not addresses.
            all.extend(answer.answer.iter().filter_map(|e| e.data.parse::<IpAddr>().ok()));
        }
        Ok(all)
    }

    /// Where the internet sees `domain` lead. This computer's own resolver is left alone: it would remember a "no such name"
    /// long after the record is there.
    pub async fn at(&self, domain: &str, ours: &[IpAddr]) -> Seen {
        let answers = futures_util::future::join_all(self.resolvers.iter().map(|r| self.resolve(r, domain))).await;
        let mut seen: Vec<Seen> = answers.into_iter().map(|a| judge(a, ours)).collect();
        // One may still remember how it was before.
        seen.sort_by_key(|s| match s {
            Seen::Here => 0,
            Seen::Elsewhere(_) => 1,
            Seen::Nothing => 2,
            Seen::Unknown(_) => 3,
        });
        seen.into_iter().next().unwrap_or(Seen::Unknown("DNS could not be asked".into()))
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Seen {
    Here,
    /// The addresses that are not this server's. One is enough: Let's Encrypt and people may pick it.
    Elsewhere(Vec<IpAddr>),
    Nothing,
    Unknown(String),
}

fn judge(answer: Result<Vec<IpAddr>, String>, ours: &[IpAddr]) -> Seen {
    match answer {
        Err(e) => Seen::Unknown(e),
        Ok(all) if all.is_empty() => Seen::Nothing,
        Ok(all) => {
            let others: Vec<IpAddr> = all.into_iter().filter(|ip| !ours.contains(ip)).collect();
            if others.is_empty() { Seen::Here } else { Seen::Elsewhere(others) }
        }
    }
}
