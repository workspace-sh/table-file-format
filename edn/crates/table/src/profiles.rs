//! Profiles (SPEC section 2, "Profiles"): what somebody writes to say where they are on a service, read
//! as one address. `@ada`, `ada`, `x.com/ada` and a pasted link are the same answer.
//!
//! Read for how it's written and never looked up: asking a service would tell it who is answering.
//! What's wrong is said without what was written, which may be a secret key.

use crate::phones;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Service {
    X,
    Bluesky,
    Nostr,
    Mastodon,
    Instagram,
    LinkedIn,
    Threads,
    TikTok,
    YouTube,
    GitHub,
    Signal,
    Telegram,
    WhatsApp,
    /// Any other `https` address.
    Other,
}

use Service::*;

const TOKENS: [(Service, &str); 14] = [
    (X, "x"),
    (Bluesky, "bluesky"),
    (Nostr, "nostr"),
    (Mastodon, "mastodon"),
    (Instagram, "instagram"),
    (LinkedIn, "linkedin"),
    (Threads, "threads"),
    (TikTok, "tiktok"),
    (YouTube, "youtube"),
    (GitHub, "github"),
    (Signal, "signal"),
    (Telegram, "telegram"),
    (WhatsApp, "whatsapp"),
    (Other, "other"),
];

impl Service {
    pub fn named(token: &str) -> Option<Service> {
        TOKENS.iter().find(|(_, t)| *t == token).map(|(s, _)| *s)
    }
    pub fn token(self) -> &'static str {
        TOKENS.iter().find(|(s, _)| *s == self).map_or("", |(_, t)| t)
    }
}

/// What was written in place of a profile, that nobody else should ever have.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Secret {
    /// A Nostr secret key, which says it is one: `nsec1…`, or `ncryptsec1…`, one kept under a password.
    Key,
    /// 64 hexadecimal digits: a secret key as easily as a public one.
    Hex,
    /// The words a key can be made from again.
    Words,
}

/// Why what was written isn't an answer.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Wrong {
    /// A secret key, or what may be one: never kept, shown or logged.
    Secret(Secret),
    /// A profile on a service that isn't asked for.
    Service(Service),
    /// It could be on more than one of those asked for.
    Pick,
    /// Not as a profile is written: on this service, when it's known which.
    Shape(Option<Service>),
}

/// The address of the profile written as `text`, on one of `services`: the one `picked`, unless what's
/// written says another by itself. `country` is the one a phone number typed without its own is of.
pub fn read(text: &str, services: &[Service], picked: Option<Service>, country: Option<&str>) -> Result<String, Wrong> {
    if let Some(kind) = secret(text) {
        return Err(Wrong::Secret(kind));
    }
    let text = text.trim_matches(|c: char| c.is_whitespace() || c.is_control() || ('\u{200b}'..='\u{200f}').contains(&c) || ('\u{202a}'..='\u{202e}').contains(&c) || ('\u{2060}'..='\u{2069}').contains(&c) || c == '\u{feff}');
    if text.is_empty() || text.chars().count() > 2048 {
        return Err(Wrong::Shape(None));
    }
    let asked = |s: Service| if services.contains(&s) { Ok(()) } else { Err(Wrong::Service(s)) };
    // What says which service it is by itself.
    if let Some((service, address)) = says_itself(text) {
        return match (asked(service), address) {
            (Ok(()), Some(address)) => Ok(address),
            (Ok(()), None) => Err(Wrong::Shape(Some(service))),
            // Any other link is taken, as the link it is.
            (Err(_), _) if services.contains(&Other) => other(text).ok_or(Wrong::Shape(None)),
            (Err(wrong), _) => Err(wrong),
        };
    }
    if text.contains("://") || text.contains('/') {
        return if services.contains(&Other) { other(text) } else { None }.ok_or(Wrong::Shape(None));
    }
    if services.contains(&Other) && (picked == Some(Other) || services.len() == 1) {
        return Err(Wrong::Shape(Some(Other)));
    }
    let named: Vec<Service> = services.iter().copied().filter(|s| *s != Other).collect();
    let one = picked.filter(|p| named.contains(p)).or(match named[..] {
        [one] => Some(one),
        _ => None,
    });
    if let Some(service) = one {
        return by_name(service, text, country).ok_or(Wrong::Shape(Some(service)));
    }
    match named.iter().any(|s| by_name(*s, text, country).is_some()) {
        true => Err(Wrong::Pick),
        false => Err(Wrong::Shape(None)),
    }
}

/// Whether `text` is a profile's address as `read` writes it, on one of `services`.
pub fn is_profile(text: &str, services: &[Service]) -> bool {
    read(text, services, None, None).is_ok_and(|address| address == text)
}

/// Whether `text` holds a secret key: whole or cut short, and wherever in it.
pub fn secret(text: &str) -> Option<Secret> {
    let close: String = text.chars().filter(|c| !c.is_whitespace() && !c.is_control()).flat_map(char::to_lowercase).collect();
    for start in ["nsec1", "ncryptsec1"] {
        for (at, _) in close.match_indices(start) {
            if close[at + start.len()..].chars().take_while(char::is_ascii_alphanumeric).count() >= 10 {
                return Some(Secret::Key);
            }
        }
    }
    if close.split(|c: char| !c.is_ascii_hexdigit()).any(|run| run.len() >= 64) {
        return Some(Secret::Hex);
    }
    let words: Vec<&str> = text.split_whitespace().collect();
    let plain = words.iter().all(|w| (3..=8).contains(&w.len()) && w.bytes().all(|b| b.is_ascii_alphabetic()));
    (words.len() >= 12 && plain).then_some(Secret::Words)
}

/// The service `text` names by how it's written, and the address, when it's one.
fn says_itself(text: &str) -> Option<(Service, Option<String>)> {
    let lower = text.to_lowercase();
    if let Some(key) = lower.strip_prefix("nostr:").or(lower.starts_with("npub1").then_some(lower.as_str())) {
        return Some((Nostr, nostr(key)));
    }
    if let Some(handle) = lower.strip_prefix("at://") {
        return Some((Bluesky, bluesky(handle.trim_end_matches('/'))));
    }
    if let Some(link) = Link::read(text) {
        return link.profile();
    }
    let name = text.strip_prefix('@').unwrap_or(text);
    if !name.contains(['@', '/']) && lower.ends_with(".bsky.social") {
        return Some((Bluesky, bluesky(name)));
    }
    // `@ada@social.example`. Without its first @ it's as likely an email address, which `by_name` takes only where Mastodon is what's asked.
    if text.starts_with('@') && name.contains('@') {
        return Some((Mastodon, mastodon(name)));
    }
    None
}

/// The address of `name` on a service known from elsewhere.
fn by_name(service: Service, text: &str, country: Option<&str>) -> Option<String> {
    let name = text.strip_prefix('@').unwrap_or(text);
    match service {
        X => x(name),
        Bluesky => bluesky(name),
        Nostr => nostr(&name.to_lowercase()),
        Mastodon => mastodon(name),
        Instagram => dotted(name, 1, 30).map(|n| format!("https://www.instagram.com/{n}")),
        LinkedIn => linkedin(name).map(|n| format!("https://www.linkedin.com/in/{n}")),
        Threads => dotted(name, 1, 30).map(|n| format!("https://www.threads.com/@{n}")),
        TikTok => dotted(name, 2, 24).map(|n| format!("https://www.tiktok.com/@{n}")),
        YouTube => youtube(name).map(|n| format!("https://www.youtube.com/@{n}")),
        GitHub => github(name),
        // A number. Only Signal can make a link of a username.
        Signal => number(text, country).map(|n| format!("https://signal.me/#p/{n}")),
        Telegram => telegram(name),
        WhatsApp => whatsapp(text, country),
        Other => other(text),
    }
}

// --- Each service's names, as it writes them ---------------------------------------------------------

fn x(name: &str) -> Option<String> {
    let ok = (1..=15).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_');
    ok.then(|| format!("https://x.com/{}", name.to_lowercase()))
}

/// Letters, digits, `_` and `.`, which a name neither starts nor ends with, nor has two of together.
fn dotted(name: &str, least: usize, most: usize) -> Option<String> {
    let ok = (least..=most).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.')) && !name.split('.').any(str::is_empty);
    ok.then(|| name.to_lowercase())
}

/// A domain name of two labels or more, letters of any script allowed, in lower case.
fn domain(name: &str) -> Option<String> {
    let labels: Vec<&str> = name.split('.').collect();
    let label = |l: &&str| !l.is_empty() && l.chars().count() <= 63 && !l.starts_with('-') && !l.ends_with('-') && l.chars().all(|c| c == '-' || c.is_alphanumeric());
    let last = labels[labels.len() - 1];
    let ok = name.len() <= 253 && labels.len() >= 2 && labels.iter().all(label) && last.chars().count() >= 2 && !last.starts_with(|c: char| c.is_ascii_digit());
    ok.then(|| name.to_lowercase())
}

/// A handle is a domain name (AT Protocol, "Handle"), and a name alone is one of Bluesky's own. A `did:` is
/// an account that may have no handle.
fn bluesky(name: &str) -> Option<String> {
    let at = |who: &str| format!("https://bsky.app/profile/{who}");
    if let Some(id) = name.strip_prefix("did:plc:") {
        return (id.len() == 24 && id.bytes().all(|b| matches!(b, b'a'..=b'z' | b'2'..=b'7'))).then(|| at(name));
    }
    if let Some(host) = name.strip_prefix("did:web:") {
        return domain(host).filter(|d| d == host).map(|_| at(name));
    }
    if !name.is_ascii() {
        return None;
    }
    if name.contains('.') { domain(name) } else { domain(&format!("{name}.bsky.social")) }.map(|handle| at(&handle))
}

/// A public key, its checksum right (NIP-19, BIP-173).
fn nostr(key: &str) -> Option<String> {
    const LETTERS: &[u8] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";
    let data: Vec<u32> = key.strip_prefix("npub1")?.bytes().map(|b| LETTERS.iter().position(|l| *l == b).map(|v| v as u32)).collect::<Option<_>>()?;
    // 32 bytes as 52 letters, whose last holds four bits of nothing, and 6 of checksum.
    if data.len() != 58 || data[51] & 0b1111 != 0 {
        return None;
    }
    let prefix = b"npub";
    let all = prefix.iter().map(|b| u32::from(b >> 5)).chain([0]).chain(prefix.iter().map(|b| u32::from(b & 31))).chain(data);
    let sum = all.fold(1u32, |sum, v| {
        let top = sum >> 25;
        [0x3b6a_57b2, 0x2650_8e6d, 0x1ea1_19fa, 0x3d42_33dd, 0x2a14_62b3].iter().enumerate().fold((sum & 0x1ff_ffff) << 5 ^ v, |s, (i, g)| if top >> i & 1 == 1 { s ^ g } else { s })
    });
    (sum == 1).then(|| format!("nostr:{key}"))
}

/// `name@server`.
fn mastodon(written: &str) -> Option<String> {
    let (name, server) = written.split_once('@')?;
    let inner = |b: u8| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-');
    let ends = |b: Option<u8>| b.is_some_and(|b| b.is_ascii_alphanumeric() || b == b'_');
    let ok = name.len() <= 64 && name.bytes().all(inner) && ends(name.bytes().next()) && ends(name.bytes().last());
    domain(server).filter(|_| ok).map(|server| format!("https://{server}/@{}", name.to_lowercase()))
}

fn linkedin(name: &str) -> Option<String> {
    let ok = (3..=100).contains(&name.chars().count()) && name.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '_');
    ok.then(|| name.to_lowercase())
}

/// Letters of any script: a short name is a whole one in some.
fn youtube(name: &str) -> Option<String> {
    let n = name.chars().count();
    let ends = |c: Option<char>| c.is_some_and(char::is_alphanumeric) || c == Some('_');
    let ok = n <= 30 && (n >= 3 || !name.is_ascii()) && name.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.' | '·')) && ends(name.chars().next());
    ok.then(|| name.to_lowercase())
}

fn github(name: &str) -> Option<String> {
    let ok = (1..=39).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) && !name.starts_with(['-', '_']);
    ok.then(|| format!("https://github.com/{}", name.to_lowercase()))
}

fn telegram(name: &str) -> Option<String> {
    let ok = (4..=32).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') && name.starts_with(|c: char| c.is_ascii_alphabetic()) && !name.ends_with('_');
    ok.then(|| format!("https://t.me/{}", name.to_lowercase()))
}

/// A whole phone number, as a service knows one: with no extension.
fn number(text: &str, country: Option<&str>) -> Option<String> {
    phones::read(text, country).ok().filter(|n| !n.contains(';'))
}

fn whatsapp(text: &str, country: Option<&str>) -> Option<String> {
    number(text, country).map(|n| format!("https://wa.me/{}", &n[1..]))
}

/// An `https` address, as it's written but for the case of its host.
fn other(text: &str) -> Option<String> {
    let link = Link::read(text)?;
    if text.to_lowercase().starts_with("http:") || domain(&link.host).is_none() || link.rest.chars().any(|c| c.is_whitespace() || c.is_control() || "<>\"{}|\\^`".contains(c)) {
        return None;
    }
    Some(format!("https://{}{}", link.host, if link.rest.is_empty() { "/" } else { link.rest }))
}

// --- Links ---------------------------------------------------------------------------------------------

/// A link of the web, with its scheme or without.
struct Link<'a> {
    host: String,
    /// The path and everything after it.
    rest: &'a str,
}

/// What looks like a server's `/@name` and is a service of another kind.
const NOT_SERVERS: [&str; 3] = ["medium.com", "substack.com", "steemit.com"];

impl<'a> Link<'a> {
    fn read(text: &'a str) -> Option<Link<'a>> {
        let scheme = text.find("://").map(|at| &text[..at]);
        let after = match scheme {
            Some(s) if s.eq_ignore_ascii_case("https") || s.eq_ignore_ascii_case("http") => &text[s.len() + 3..],
            Some(_) => return None,
            None if text.contains('/') => text,
            None => return None,
        };
        let end = after.find(['/', '?', '#']).unwrap_or(after.len());
        let host = domain(after[..end].strip_suffix('.').unwrap_or(&after[..end]))?;
        Some(Link { host, rest: &after[end..] })
    }

    /// The profile it's a link to, when its host says which service it's on.
    fn profile(&self) -> Option<(Service, Option<String>)> {
        let path = self.rest.split(['?', '#']).next().unwrap_or_default();
        let parts: Option<Vec<String>> = path.split('/').filter(|p| !p.is_empty()).map(decoded).collect();
        let parts = parts.unwrap_or_default();
        let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
        // A name that is a page of the service's own.
        let only = |taken: &[&str]| match parts[..] {
            [name] if !taken.iter().any(|t| name.eq_ignore_ascii_case(t)) => Some(name),
            _ => None,
        };
        let at = || match parts[..] {
            [name] => name.strip_prefix('@'),
            _ => None,
        };
        let host = ["www.", "m.", "mobile."].iter().find_map(|p| self.host.strip_prefix(p)).unwrap_or(&self.host);
        Some(match host {
            "x.com" | "twitter.com" => (X, only(&["home", "explore", "search", "settings", "login", "signup", "messages", "notifications", "share", "intent", "i", "tos", "privacy"]).and_then(|n| x(n.strip_prefix('@').unwrap_or(n)))),
            "bsky.app" => (Bluesky, match parts[..] {
                ["profile", who] => bluesky(who),
                _ => None,
            }),
            "instagram.com" => (Instagram, only(&["p", "reel", "reels", "stories", "explore", "accounts", "direct", "about"]).and_then(|n| by_name(Instagram, n, None))),
            "threads.com" | "threads.net" => (Threads, at().and_then(|n| by_name(Threads, n, None))),
            "tiktok.com" => (TikTok, at().and_then(|n| by_name(TikTok, n, None))),
            "youtube.com" => (YouTube, match parts[..] {
                // A channel with no name of its own; its id's capitals matter.
                ["channel", id] if id.len() == 24 && id.starts_with("UC") && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) => Some(format!("https://www.youtube.com/channel/{id}")),
                _ => at().and_then(|n| by_name(YouTube, n, None)),
            }),
            "github.com" => (GitHub, only(&["about", "explore", "features", "join", "login", "marketplace", "new", "notifications", "orgs", "pricing", "search", "settings", "sponsors", "topics", "trending"]).and_then(github)),
            "t.me" | "telegram.me" => (Telegram, only(&["joinchat", "addstickers", "addemoji", "share", "proxy", "socks", "login", "setlanguage"]).and_then(telegram)),
            "wa.me" => (WhatsApp, only(&[]).and_then(|n| whatsapp(&format!("+{}", n.strip_prefix('+').unwrap_or(n)), None))),
            "whatsapp.com" | "api.whatsapp.com" => {
                let number = self.rest.split_once('?').and_then(|(_, q)| q.split(['&', '#']).find_map(|p| p.strip_prefix("phone="))).and_then(decoded);
                (WhatsApp, number.and_then(|n| whatsapp(&format!("+{}", n.trim().trim_start_matches('+')), None)))
            }
            "signal.me" => (Signal, self.rest.split_once('#').and_then(|(_, shared)| {
                if let Some(number) = shared.strip_prefix("p/") {
                    return self::number(&decoded(number)?, None).map(|n| format!("https://signal.me/#p/{n}"));
                }
                let code = shared.strip_prefix("eu/")?;
                let ok = (16..=256).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'=' | b'+' | b'/'));
                ok.then(|| format!("https://signal.me/#eu/{code}"))
            })),
            _ if host == "linkedin.com" || host.strip_suffix(".linkedin.com").is_some_and(|l| l.len() == 2) => (LinkedIn, match parts[..] {
                [kind @ ("in" | "company"), name] => linkedin(name).map(|n| format!("https://www.linkedin.com/{kind}/{n}")),
                // The page in another language.
                ["in", name, language] if language.len() == 2 => linkedin(name).map(|n| format!("https://www.linkedin.com/in/{n}")),
                _ => None,
            }),
            _ => {
                // A page about a key, on whichever site shows one.
                if let Some(key) = parts.iter().map(|p| p.to_lowercase()).find(|p| p.starts_with("npub1")) {
                    return Some((Nostr, nostr(&key)));
                }
                if NOT_SERVERS.contains(&host) {
                    return None;
                }
                let name = match parts[..] {
                    [name] => name.strip_prefix('@')?,
                    ["users", name] if !name.contains('@') => name,
                    _ => return None,
                };
                // Somebody of another server, as seen from this one.
                (Mastodon, mastodon(&if name.contains('@') { name.to_string() } else { format!("{name}@{}", self.host) }))
            }
        })
    }
}

/// A part of an address with its `%` escapes read. None when they aren't text.
fn decoded(part: &str) -> Option<String> {
    let b = part.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let digits = part.get(i + 1..i + 3).filter(|d| d.bytes().all(|b| b.is_ascii_hexdigit()))?;
            out.push(u8::from_str_radix(digits, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [Service; 13] = [X, Bluesky, Nostr, Mastodon, Instagram, LinkedIn, Threads, TikTok, YouTube, GitHub, Signal, Telegram, WhatsApp];
    fn read_(text: &str, services: &[Service], picked: Option<Service>) -> Result<String, Wrong> {
        read(text, services, picked, None)
    }
    // The keys NIP-19 gives as its examples.
    const NPUB: &str = "npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg";
    const NSEC: &str = "nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5";

    #[test]
    fn a_name_and_a_link_are_the_same_answer() {
        for (service, want, written) in [
            (X, "https://x.com/ada_l", &["ada_l", "@ada_l", "@Ada_L", " ada_l ", "x.com/ada_l", "https://twitter.com/ada_l?s=20", "https://mobile.twitter.com/Ada_L/", "https://x.com/@ada_l"][..]),
            (Bluesky, "https://bsky.app/profile/ada.bsky.social", &["ada", "@ada", "ada.bsky.social", "@Ada.bsky.social", "bsky.app/profile/ada.bsky.social", "at://ada.bsky.social"]),
            (Bluesky, "https://bsky.app/profile/ada.example", &["ada.example", "@ada.example", "https://bsky.app/profile/ada.example/"]),
            (Mastodon, "https://social.example/@ada", &["@ada@social.example", "ada@social.example", "https://social.example/@ada", "https://social.example/users/ada", "https://other.example/@ada@social.example"]),
            (Instagram, "https://www.instagram.com/ada.l", &["ada.l", "@ada.l", "instagram.com/ada.l/", "https://www.instagram.com/ada.l?igsh=abc"]),
            (LinkedIn, "https://www.linkedin.com/in/ada-l-1", &["ada-l-1", "https://uk.linkedin.com/in/ada-l-1", "linkedin.com/in/Ada-L-1/en", "https://www.linkedin.com/in/ada-l-1?trk=x"]),
            (LinkedIn, "https://www.linkedin.com/in/adé-l", &["https://www.linkedin.com/in/ad%C3%A9-l/"]),
            (Threads, "https://www.threads.com/@ada", &["ada", "https://www.threads.net/@ada", "threads.com/@ada"]),
            (TikTok, "https://www.tiktok.com/@ada", &["ada", "@ada", "https://www.tiktok.com/@ada?lang=en"]),
            (YouTube, "https://www.youtube.com/@ada-l", &["ada-l", "@Ada-L", "https://m.youtube.com/@ada-l"]),
            (GitHub, "https://github.com/ada-l", &["ada-l", "@ada-l", "github.com/Ada-L"]),
            (Signal, "https://signal.me/#p/+442079460000", &["+44 20 7946 0000", "https://signal.me/#p/+442079460000", "signal.me/#p/%2B442079460000"]),
            (Signal, "https://signal.me/#eu/AbCdEfGhIjKlMnOpQr-_", &["https://signal.me/#eu/AbCdEfGhIjKlMnOpQr-_"]),
            (YouTube, "https://www.youtube.com/channel/UCabcdefghijklmnopqrstUV", &["youtube.com/channel/UCabcdefghijklmnopqrstUV"]),
            (Telegram, "https://t.me/ada_l", &["ada_l", "@ada_l", "t.me/ada_l", "https://telegram.me/Ada_L"]),
            (WhatsApp, "https://wa.me/442079460000", &["+44 20 7946 0000", "wa.me/442079460000", "https://api.whatsapp.com/send?phone=442079460000&text=hi", "https://wa.me/+442079460000"]),
        ] {
            for w in written {
                assert_eq!(read_(w, &[service], None), Ok(want.to_string()), "{w}");
            }
            assert!(is_profile(want, &[service]), "{want} is read back as itself");
            assert!(is_profile(want, &ALL), "{want} says which it is");
        }
    }

    #[test]
    fn nostr_by_its_checksum() {
        let want = format!("nostr:{NPUB}");
        for w in [NPUB.to_string(), want.clone(), NPUB.to_uppercase(), format!("https://njump.example/{NPUB}"), format!("https://reader.example/p/{NPUB}")] {
            assert_eq!(read_(&w, &ALL, None), Ok(want.clone()), "{w}");
        }
        for w in [NPUB.replace("10elf", "10efl"), NPUB[..60].to_string(), format!("{NPUB}q")] {
            assert_eq!(read_(&w, &ALL, None), Err(Wrong::Shape(Some(Nostr))), "{w}");
        }
        assert_eq!(read_("ada@example.org", &[Nostr], None), Err(Wrong::Shape(Some(Nostr))), "a name that has to be looked up");
    }

    #[test]
    fn a_secret_key_is_one_wherever_it_is() {
        let hex = "67dea2ed018072d675f5415ecfaed7d2597555e202d85b3d65ea4e58d2d92ffa";
        let words = "leader monkey parrot ring guide accident before fence cannon height naive bean";
        for (kind, w) in [
            (Secret::Key, NSEC.to_string()),
            (Secret::Key, NSEC.to_uppercase()),
            (Secret::Key, format!("nostr:{NSEC}")),
            (Secret::Key, format!("https://reader.example/p/{NSEC}")),
            (Secret::Key, format!("my key is {NSEC}")),
            (Secret::Key, NSEC[..30].to_string()),
            (Secret::Key, format!("{} {}", &NSEC[..20], &NSEC[20..])),
            (Secret::Key, format!("{NPUB} {NSEC}")),
            (Secret::Hex, hex.to_string()),
            (Secret::Hex, format!("https://x.com/{hex}")),
            (Secret::Words, words.to_string()),
        ] {
            for services in [&ALL[..], &[Nostr], &[X], &[Other]] {
                assert_eq!(read_(&w, services, None), Err(Wrong::Secret(kind)), "{w}");
            }
        }
        for w in ["nsec1", "nsec1_fan", NPUB, "ada"] {
            assert_eq!(secret(w), None, "{w}");
        }
    }

    #[test]
    fn another_services_is_said_to_be() {
        for (w, which) in [
            ("https://www.instagram.com/ada", Instagram),
            ("https://www.instagram.com/p/abc/", Instagram),
            ("x.com/ada", X),
            (NPUB, Nostr),
            ("@ada@social.example", Mastodon),
            ("https://social.example/@ada", Mastodon),
            ("t.me/ada_l", Telegram),
        ] {
            assert_eq!(read_(w, &[Bluesky], None), Err(Wrong::Service(which)), "{w}");
        }
        // An email address says nothing of a service.
        assert_eq!(read_("ada@example.org", &[Bluesky, X], None), Err(Wrong::Shape(None)));
    }

    #[test]
    fn with_several_a_name_alone_has_to_be_picked_for() {
        let two = [Bluesky, X];
        assert_eq!(read_("ada", &two, None), Err(Wrong::Pick));
        assert_eq!(read_("ada", &two, Some(X)), Ok("https://x.com/ada".into()));
        assert_eq!(read_("ada", &two, Some(Instagram)), Err(Wrong::Pick), "one that isn't asked for is no pick");
        assert_eq!(read("020 7946 0000", &[WhatsApp], None, Some("GB")), Ok("https://wa.me/442079460000".into()), "a number takes the question's country");
        // What says it by itself is believed over what was picked.
        assert_eq!(read_("https://x.com/ada", &two, Some(Bluesky)), Ok("https://x.com/ada".into()));
        assert_eq!(read_("@ada.bsky.social", &two, Some(X)), Ok("https://bsky.app/profile/ada.bsky.social".into()));
        assert_eq!(read_("no one's", &two, None), Err(Wrong::Shape(None)));
        assert_eq!(read_("no one's", &two, Some(X)), Err(Wrong::Shape(Some(X))));
    }

    #[test]
    fn what_isnt_a_profile_isnt() {
        for (service, w) in [
            (X, "https://x.com/ada/status/1"),
            (X, "https://x.com/home"),
            (X, "a_name_past_fifteen"),
            (X, "https://ada@x.com/ada"),
            (Bluesky, "https://bsky.app/profile/ada.example/post/1"),
            (Bluesky, "ada_l"),
            (Instagram, "ada..l"),
            (Instagram, "https://www.instagram.com/p/abc"),
            (YouTube, "https://www.youtube.com/watch?v=abc"),
            (GitHub, "https://github.com/ada/engine"),
            (Mastodon, "ada"),
            (Mastodon, "@ada@localhost"),
            (Signal, "ada.42"),
            (Signal, "020 7946 0000"),
            (Telegram, "https://t.me/+abcdef"),
            (WhatsApp, "020 7946 0000"),
            (WhatsApp, "https://chat.whatsapp.com/abc"),
            (TikTok, "https://www.tiktok.com/@ada/video/1"),
        ] {
            assert!(matches!(read_(w, &[service], None), Err(Wrong::Shape(_))), "{w}: {:?}", read_(w, &[service], None));
        }
    }

    #[test]
    fn other_takes_a_link_and_only_a_link() {
        assert_eq!(read_("https://Ada.example/About?x=1", &[X, Other], None), Ok("https://ada.example/About?x=1".into()));
        assert_eq!(read_("ada.example/me", &[Other], None), Ok("https://ada.example/me".into()));
        assert_eq!(read_("https://medium.com/@ada", &[Mastodon, Other], None), Ok("https://medium.com/@ada".into()));
        assert_eq!(read_("ada", &[X, Other], Some(Other)), Err(Wrong::Shape(Some(Other))), "it was to be a link");
        for w in ["ada", "http://ada.example/", "javascript://ada.example/%0aalert(1)", "https://localhost/", "mailto:ada@example.org"] {
            assert!(read_(w, &[Other], None).is_err(), "{w}");
        }
        assert_eq!(read_("ada", &[X, Other], None), Ok("https://x.com/ada".into()), "a name is the one service's");
    }

    #[test]
    fn whatever_is_read_is_read_back_as_itself() {
        let pieces = ["ada", "@", ".", "/", "https://", "x.com", "bsky.app/profile/", "social.example", "%C3%A9", "%", "#", "?", "é", "１", "UC", "+44", "2079460000", ":", "signal:", "npub1", " ", "\u{202e}", "-", "_"];
        let mut seed = 7u32;
        for _ in 0..200_000 {
            let mut next = |n: usize| {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                seed as usize % n
            };
            let text: String = (0..1 + next(6)).map(|_| pieces[next(pieces.len())]).collect();
            for services in [&ALL[..], &ALL[next(13)..][..1], &[Other]] {
                if let Ok(address) = read_(&text, services, None) {
                    assert!(is_profile(&address, services), "{text:?} gave {address:?}");
                    assert!(crate::encoding::is_uri(&address), "{address:?} is a URI");
                }
            }
        }
    }
}
