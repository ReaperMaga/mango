//! `mango-server domain`: getting a name to lead to this server, asked and shown in the terminal. The installer runs it before the first
//! start. It either adds the record at Cloudflare or shows the one to add, then waits until the internet sees it.

mod cloudflare;
mod look;
#[cfg(test)]
mod tests;

use std::io;
use std::net::IpAddr;
use std::path::Path;
use std::time::{Duration, Instant};

use cliclack::{confirm, input, intro, note, outro, password, select, spinner};
use tokio::runtime::Runtime;

use cloudflare::{change, looks_like_token, token_link, Change, Cloudflare, Expiry, Record, Zone, TOKENS};
use look::{is_public, Here, Look, Seen};

const LOOK_EVERY: Duration = Duration::from_secs(5);
/// How long before the person is asked whether to go on without it.
const LOOK_FOR: Duration = Duration::from_secs(120);

/// A name as people type it, without the address around it, as DNS has it.
fn domain_name(text: &str) -> Result<String, String> {
    let text = text.trim();
    let text = text.strip_prefix("https://").or(text.strip_prefix("http://")).unwrap_or(text);
    let text = text.strip_suffix('/').unwrap_or(text);
    let wrong = || "Type a domain name such as mango.example.com.".to_string();
    let Ok(url::Host::Domain(name)) = url::Host::parse(text) else { return Err(wrong()) };
    let label = |l: &str| !l.is_empty() && l.len() <= 63 && !l.starts_with('-') && !l.ends_with('-') && l.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    let last = name.rsplit('.').next().unwrap_or_default();
    if name.len() > 253 || !name.contains('.') || !name.split('.').all(label) || !last.starts_with(|c: char| c.is_ascii_alphabetic()) {
        return Err(wrong());
    }
    Ok(name)
}

fn address(text: &str) -> Result<IpAddr, String> {
    match text.trim().parse() {
        Ok(ip) if is_public(ip) => Ok(ip),
        Ok(_) => Err("That address is not reachable from the internet.".into()),
        Err(_) => Err("Type an IP address such as 203.0.113.24.".into()),
    }
}

/// The day to let the token run out, `YYYY-MM-DD`. Cloudflare ends it when that day begins, in UTC: tomorrow, or the day after when
/// tomorrow is about to begin.
fn last_day(now: i64) -> String {
    let days = (now + 2 * 60 * 60) / (24 * 60 * 60) + 1;
    // Howard Hinnant's civil_from_days.
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    format!("{:04}-{month:02}-{day:02}", yoe + era * 400 + i64::from(month <= 2))
}

fn list(addresses: &[IpAddr]) -> String {
    addresses.iter().map(|a| a.to_string()).collect::<Vec<_>>().join(", ")
}

/// `text` in lines of at most `width`, broken between words: a terminal breaks anywhere.
fn wrapped(text: &str, width: usize) -> String {
    let mut lines: Vec<String> = Vec::new();
    for line in text.lines() {
        let mut now = String::new();
        for word in line.split(' ') {
            if !now.is_empty() && now.chars().count() + 1 + word.chars().count() > width {
                lines.push(std::mem::take(&mut now));
            } else if !now.is_empty() {
                now.push(' ');
            }
            now.push_str(word);
        }
        lines.push(now);
    }
    lines.join("\n")
}

/// cliclack's messages, as wide as the terminal.
mod log {
    use std::fmt::Display;
    use std::io::Result;

    fn fit(text: impl Display) -> String {
        let columns = rustix::termios::tcgetwinsize(std::io::stderr()).map_or(80, |size| usize::from(size.ws_col));
        // The line at the side takes three; a size nobody set is 0.
        super::wrapped(&text.to_string(), if columns < 30 { 77 } else { columns - 3 })
    }

    pub fn info(text: impl Display) -> Result<()> {
        cliclack::log::info(fit(text))
    }
    pub fn step(text: impl Display) -> Result<()> {
        cliclack::log::step(fit(text))
    }
    pub fn success(text: impl Display) -> Result<()> {
        cliclack::log::success(fit(text))
    }
    pub fn warning(text: impl Display) -> Result<()> {
        cliclack::log::warning(fit(text))
    }
    pub fn error(text: impl Display) -> Result<()> {
        cliclack::log::error(fit(text))
    }
}

/// Stopped with Ctrl+C or Esc, or something the person can act on.
fn told(e: io::Error) -> String {
    if e.kind() == io::ErrorKind::Interrupted { "Stopped. Nothing more was changed.".into() } else { format!("The terminal could not be used: {e}") }
}

#[derive(Clone, PartialEq, Eq)]
enum Way {
    Cloudflare,
    ByHand,
    There,
}

struct Setup {
    runtime: Runtime,
    look: Look,
    cloudflare: String,
}

/// Ask for what is missing and get the name to lead here. `write`: a file for the name, for the installer.
pub fn run(runtime: Runtime, given: Option<String>, write: Option<&Path>) -> Result<(), String> {
    if !io::IsTerminal::is_terminal(&io::stdin()) || !io::IsTerminal::is_terminal(&io::stderr()) {
        return Err("This asks questions: run it in a terminal.".into());
    }
    let given = given.map(|d| domain_name(&d)).transpose()?;
    crate::tls::use_ring();
    let http = reqwest::Client::builder()
        .user_agent("mango-server")
        .connect_timeout(Duration::from_secs(8))
        // Nobody asked here has a reason to send the token elsewhere.
        .redirect(reqwest::redirect::Policy::none())
        .https_only(!cfg!(debug_assertions))
        .build()
        .map_err(|e| format!("Could not prepare HTTPS requests: {e}"))?;
    // A debug build may be pointed at pretend services; a release never.
    let or = |name: &str, default: &str| cfg!(debug_assertions).then(|| std::env::var(name).ok()).flatten().unwrap_or(default.into());
    let setup = Setup {
        runtime,
        look: Look {
            http,
            trace: or("MANGO_TEST_TRACE", "https://1.1.1.1/cdn-cgi/trace"),
            resolvers: vec![or("MANGO_TEST_DNS", "https://cloudflare-dns.com/dns-query"), or("MANGO_TEST_DNS", "https://dns.google/resolve")],
        },
        cloudflare: or("MANGO_TEST_CLOUDFLARE", "https://api.cloudflare.com/client/v4"),
    };
    let domain = setup.ask(given)?;
    if let Some(file) = write {
        std::fs::write(file, format!("{domain}\n")).map_err(|e| format!("Could not write {}: {e}", file.display()))?;
    }
    Ok(())
}

impl Setup {
    fn ask(&self, given: Option<String>) -> Result<String, String> {
        intro("Mango Server: your domain").map_err(told)?;
        let domain = match given {
            Some(domain) => domain,
            None => {
                let typed: String = input("Domain people reach this server at")
                    .placeholder("mango.example.com")
                    .validate(|t: &String| domain_name(t).map(|_| ()))
                    .interact()
                    .map_err(told)?;
                domain_name(&typed)?
            }
        };
        let looking = spinner();
        looking.start("Looking for this server's public address");
        let mut here = self.runtime.block_on(self.look.here());
        looking.clear();
        let mut ask = input("This server's public address").validate(|t: &String| address(t).map(|_| ()));
        if let Some(found) = here.address {
            ask = ask.default_input(&found.to_string());
        }
        let ip = address(&ask.interact::<String>().map_err(told)?)?;
        if !here.all.contains(&ip) {
            here.all.push(ip);
        }
        if let Some(own) = here.behind {
            log::warning(format!(
                "Its own address is {own}, so a router or your hoster's network is in between.\nIt has to pass port 443 (TCP) on to this server, and 41337 (TCP and UDP) for Lore."
            ))
            .map_err(told)?;
        }
        let way = select(format!("Who manages the DNS of {domain}?"))
            .item(Way::Cloudflare, "Cloudflare", "adds the record for you")
            .item(Way::ByHand, "Someone else", "shows the record to add")
            .item(Way::There, "The record is there already", "only checks it")
            .interact()
            .map_err(told)?;
        let by_hand = match way {
            Way::Cloudflare => !self.at_cloudflare(&domain, ip)?,
            Way::ByHand => true,
            Way::There => false,
        };
        if by_hand {
            self.by_hand(&domain, ip)?;
        }
        let leads = self.wait(&domain, &here)?;
        outro(if leads { format!("{domain} leads to this server.") } else { format!("Going on. The certificate comes once {domain} leads to this server.") })
            .map_err(told)?;
        Ok(domain)
    }

    fn by_hand(&self, domain: &str, ip: IpAddr) -> Result<(), String> {
        let kind = if ip.is_ipv4() { "A" } else { "AAAA" };
        note("Add this record where your domain's DNS is managed", format!("Type   {kind}\nName   {domain}\nValue  {ip}\nTTL    automatic, or the default"))
            .and_then(|()| log::info("Some want only the part before your domain as the name.\nRemove other A, AAAA and CNAME records with the same name."))
            .and_then(|()| confirm("Is it added?").initial_value(true).interact())
            .map(|_| ())
            .map_err(told)
    }

    /// Whether the record is there now. `false`: the person would rather add it themselves.
    fn at_cloudflare(&self, domain: &str, ip: IpAddr) -> Result<bool, String> {
        let now = crate::auth::now_ms() / 1000;
        log::step(format!(
            "Make a token for this one change:\n\
             1. Open the link below. The permission to edit DNS is filled in.\n\
             2. Under the zones, choose only the domain {domain} belongs to.\n\
             3. Under the expiration, choose Custom and {}: it stops working when that day begins (UTC).\n\
             4. Create the token and copy it.\n\
             Mango Server uses it now and does not keep it.",
            last_day(now)
        ))
        .map_err(told)?;
        // By itself, so it can be copied whole.
        eprintln!("\n{}\n", token_link());
        loop {
            let token: String = password("Cloudflare token")
                .mask('•')
                .validate(|t: &String| if looks_like_token(t.trim()) { Ok(()) } else { Err("That does not look like a Cloudflare token.") })
                .interact()
                .map_err(told)?;
            let client = Cloudflare::new(self.cloudflare.clone(), self.look.http.clone(), token.trim())?;
            drop(token);
            match self.apply(&client, domain, ip) {
                Ok(done) => {
                    self.farewell(&client)?;
                    return Ok(done);
                }
                Err(Stop::Person(e)) => return Err(e),
                Err(Stop::Cloudflare(e)) => log::error(e).map_err(told)?,
            }
            if !confirm("Try again with a token?").initial_value(true).interact().map_err(told)? {
                return Ok(false);
            }
        }
    }

    fn apply(&self, client: &Cloudflare, domain: &str, ip: IpAddr) -> Result<bool, Stop> {
        let asking = spinner();
        asking.start("Asking Cloudflare");
        let found: Result<Option<(Zone, Vec<Record>)>, String> = self.runtime.block_on(async {
            let Some(zone) = client.zone(domain).await? else { return Ok(None) };
            let records = client.records(&zone, domain).await?;
            Ok(Some((zone, records)))
        });
        asking.clear();
        let Some((zone, records)) = found? else {
            return Err(Stop::Cloudflare(format!("This token sees no domain at Cloudflare that {domain} belongs to. Choose that domain when you make the token.")));
        };
        if zone.status != "active" {
            log::warning(format!("Cloudflare does not manage {} yet: change its nameservers to Cloudflare's at your registrar.", zone.name))?;
        }
        let old = match change(&records, ip) {
            Change::None => {
                log::success(format!("The record is there already: {domain} → {ip}"))?;
                return Ok(true);
            }
            Change::Add => Vec::new(),
            Change::Replace(old) => {
                let lines: Vec<String> =
                    old.iter().map(|r| format!("{:<5}  {}{}", r.kind, shown(&r.content), if r.proxied { "  (through Cloudflare's proxy)" } else { "" })).collect();
                note(format!("{domain} leads somewhere already"), lines.join("\n"))?;
                if !confirm(format!("Replace this with {ip}, without the proxy?")).initial_value(false).interact()? {
                    return Ok(false);
                }
                old
            }
        };
        self.runtime.block_on(client.point(&zone, domain, ip, &old))?;
        log::success(format!("Record {}: {domain} → {ip}", if old.is_empty() { "added" } else { "changed" }))?;
        Ok(true)
    }

    fn farewell(&self, client: &Cloudflare) -> Result<(), String> {
        match self.runtime.block_on(client.expiry()) {
            Expiry::On(day) => log::info(format!("The token is not needed any more. It runs out by itself on {day}; you can delete it now:\n{TOKENS}")),
            Expiry::Never => log::warning(format!("The token is not needed any more, and it never runs out by itself. Delete it now:\n{TOKENS}")),
            Expiry::Unknown => log::info(format!("The token is not needed any more. Delete it here:\n{TOKENS}")),
        }
        .map_err(told)
    }

    /// Until the name leads here, or the person goes on without.
    fn wait(&self, domain: &str, here: &Here) -> Result<bool, String> {
        loop {
            let waiting = spinner();
            waiting.start(format!("Waiting until {domain} leads to this server"));
            let until = Instant::now() + LOOK_FOR;
            let seen = self.runtime.block_on(async {
                loop {
                    let seen = self.look.at(domain, &here.all).await;
                    // What leads elsewhere may only be remembered from before.
                    if seen == Seen::Here || Instant::now() + LOOK_EVERY > until {
                        return seen;
                    }
                    tokio::time::sleep(LOOK_EVERY).await;
                }
            });
            if seen == Seen::Here {
                waiting.stop("DNS answers with this server's address");
                return Ok(true);
            }
            waiting.clear();
            log::warning(match seen {
                Seen::Elsewhere(others) => format!(
                    "{domain} leads to {}, which is not this server.\nRemove that record, or turn the proxy off if it is Cloudflare's. A change can take a while to show.",
                    list(&others)
                ),
                Seen::Unknown(e) => format!("{e}."),
                _ => format!("{domain} has no address yet. A new record can take a while to show."),
            })
            .map_err(told)?;
            if !confirm("Keep waiting?").initial_value(true).interact().map_err(told)? {
                return Ok(false);
            }
        }
    }
}

/// Text from someone else's record, for a terminal.
fn shown(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(100).collect()
}

enum Stop {
    /// The terminal: Ctrl+C ends everything.
    Person(String),
    /// Another token may help.
    Cloudflare(String),
}

impl From<io::Error> for Stop {
    fn from(e: io::Error) -> Self {
        Stop::Person(told(e))
    }
}

impl From<String> for Stop {
    fn from(e: String) -> Self {
        Stop::Cloudflare(e)
    }
}
