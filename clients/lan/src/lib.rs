use std::{
    collections::{BTreeSet, HashMap},
    net::{Ipv4Addr, SocketAddrV4},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use quinn::{
    ClientConfig, Connection, Endpoint, RecvStream, SendStream, ServerConfig, TransportConfig,
};
use rustls::{
    pki_types::{CertificateDer, PrivatePkcs8KeyDer},
    RootCertStore,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    sync::{mpsc, Semaphore},
    time::timeout,
};
use uuid::Uuid;

const NAME: &str = "backrooms-infinity.lan";
const TIMEOUT: Duration = Duration::from_secs(8);
const MESSAGE_MAX: usize = 96 * 1024;
const MAX_PLAYERS: usize = 7;

type Result<T> = std::result::Result<T, String>;
type Emit = Arc<dyn Fn(Event) + Send + Sync>;

#[derive(Debug, Clone, Serialize)]
pub struct Event {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub peer: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
}

#[derive(Debug, Serialize)]
pub struct HostInfo {
    pub addresses: Vec<Ipv4Addr>,
    pub port: u16,
    pub fingerprint: String,
    pub invitation: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Invite {
    version: u8,
    certificate: String,
    key: String,
}

#[derive(Default, Clone)]
pub struct Lan {
    room: Arc<Mutex<Option<Room>>>,
}

struct Room {
    id: Uuid,
    endpoint: Endpoint,
    peers: HashMap<String, mpsc::Sender<Vec<u8>>>,
}

fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn is_local(ip: Ipv4Addr) -> bool {
    ip.is_private() || ip.is_link_local() || ip.is_loopback()
}

fn local_addresses() -> Vec<Ipv4Addr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|interface| match interface.ip() {
            std::net::IpAddr::V4(ip) if is_local(ip) && !ip.is_loopback() => Some(ip),
            _ => None,
        })
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}

fn transport() -> Arc<TransportConfig> {
    let mut transport = TransportConfig::default();
    transport
        .max_concurrent_bidi_streams(1_u8.into())
        .max_concurrent_uni_streams(0_u8.into())
        .stream_receive_window((192 * 1024_u32).into())
        .receive_window((384 * 1024_u32).into())
        .keep_alive_interval(Some(Duration::from_secs(4)))
        .max_idle_timeout(Some(
            Duration::from_secs(14).try_into().expect("bounded timeout"),
        ));
    Arc::new(transport)
}

async fn read_frame(stream: &mut RecvStream) -> Result<Vec<u8>> {
    let len = stream.read_u32().await.map_err(error)? as usize;
    if !(1..=MESSAGE_MAX).contains(&len) {
        return Err("Invalid game message size".into());
    }
    let mut buf = vec![0; len];
    stream.read_exact(&mut buf).await.map_err(error)?;
    Ok(buf)
}

async fn write_frame(stream: &mut SendStream, buf: &[u8]) -> Result<()> {
    if !(1..=MESSAGE_MAX).contains(&buf.len()) {
        return Err("Invalid game message size".into());
    }
    stream.write_u32(buf.len() as u32).await.map_err(error)?;
    stream.write_all(buf).await.map_err(error)?;
    Ok(())
}

impl Lan {
    pub fn close(&self) {
        if let Some(room) = self.room.lock().unwrap().take() {
            room.endpoint.close(0_u8.into(), b"room closed");
        }
    }

    fn set_room(&self, endpoint: Endpoint) -> Result<Uuid> {
        let mut room = self.room.lock().unwrap();
        if room.is_some() {
            return Err("Close the current LAN session first".into());
        }
        let id = Uuid::new_v4();
        *room = Some(Room {
            id,
            endpoint,
            peers: HashMap::new(),
        });
        Ok(id)
    }

    fn clear_room(&self, id: Uuid) {
        let mut guard = self.room.lock().unwrap();
        if guard.as_ref().is_some_and(|room| room.id == id) {
            if let Some(room) = guard.take() {
                room.endpoint.close(0_u8.into(), b"room closed");
            }
        }
    }

    pub fn host(&self, port: u16, emit: Emit) -> Result<HostInfo> {
        let keys = rcgen::generate_simple_self_signed(vec![NAME.into()]).map_err(error)?;
        let certificate = keys.cert.der().to_vec();
        let fingerprint = format!("{:x}", Sha256::digest(&certificate));
        let pairing = Uuid::new_v4().simple().to_string();
        let invite = Invite {
            version: 1,
            certificate: URL_SAFE_NO_PAD.encode(&certificate),
            key: pairing.clone(),
        };
        let invitation = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&invite).map_err(error)?);
        let mut config = ServerConfig::with_single_cert(
            vec![CertificateDer::from(certificate)],
            PrivatePkcs8KeyDer::from(keys.key_pair.serialize_der()).into(),
        )
        .map_err(error)?;
        config.transport_config(transport());
        let endpoint = Endpoint::server(
            config,
            SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, port).into(),
        )
        .map_err(error)?;
        let port = endpoint.local_addr().map_err(error)?.port();
        let id = self.set_room(endpoint.clone())?;
        let lan = self.clone();
        let permits = Arc::new(Semaphore::new(MAX_PLAYERS));

        tokio::spawn(async move {
            while let Some(incoming) = endpoint.accept().await {
                let allowed_ip = matches!(incoming.remote_address().ip(), std::net::IpAddr::V4(ip) if is_local(ip));
                if !allowed_ip {
                    incoming.refuse();
                    continue;
                }
                // Validate the address before allocating a TLS slot (anti-amplification). Quinn
                // handles its short-lived Retry cookie; no packet leaves for non-LAN sources.
                if !incoming.remote_address_validated() && incoming.may_retry() {
                    let _ = incoming.retry();
                    continue;
                }
                let Ok(permit) = permits.clone().try_acquire_owned() else {
                    incoming.refuse();
                    continue;
                };
                let (lan, emit, pairing) = (lan.clone(), emit.clone(), pairing.clone());
                tokio::spawn(async move {
                    let _permit = permit;
                    let handshake = async {
                        let conn = incoming.await.map_err(error)?;
                        let (mut send, mut recv) = conn.accept_bi().await.map_err(error)?;
                        let token = read_frame(&mut recv).await?;
                        if !bool::from(token.as_slice().ct_eq(pairing.as_bytes())) {
                            conn.close(1_u8.into(), b"invitation required");
                            return Err("Incorrect invitation".into());
                        }
                        write_frame(&mut send, b"Backrooms-LAN/1").await?;
                        Ok::<_, String>((conn, send, recv))
                    };
                    if let Ok(Ok((conn, send, recv))) = timeout(TIMEOUT, handshake).await {
                        // This identifier is local to the host; guest sees its remote as "host".
                        lan.peer(
                            id,
                            Uuid::new_v4().to_string(),
                            conn,
                            send,
                            recv,
                            emit,
                            false,
                        )
                        .await;
                    }
                });
            }
        });
        Ok(HostInfo {
            addresses: local_addresses(),
            port,
            fingerprint,
            invitation,
        })
    }

    pub async fn join(&self, address: &str, invitation: &str, emit: Emit) -> Result<String> {
        let addr: SocketAddrV4 = address
            .parse()
            .map_err(|_| "Enter a local IPv4 address and UDP port")?;
        if !is_local(*addr.ip()) || addr.port() == 0 {
            return Err("Only LAN addresses are allowed".into());
        }
        if invitation.len() > 4096 {
            return Err("Invalid invitation size".into());
        }
        let invite: Invite =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(invitation).map_err(error)?)
                .map_err(|_| "Invalid LAN invitation")?;
        if invite.version != 1
            || invite.key.len() != 32
            || !invite.key.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err("Invalid LAN invitation".into());
        }
        let mut roots = RootCertStore::empty();
        roots
            .add(CertificateDer::from(
                URL_SAFE_NO_PAD.decode(&invite.certificate).map_err(error)?,
            ))
            .map_err(error)?;
        let mut config = ClientConfig::with_root_certificates(Arc::new(roots)).map_err(error)?;
        config.transport_config(transport());
        let mut endpoint =
            Endpoint::client(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0).into()).map_err(error)?;
        endpoint.set_default_client_config(config);
        let id = self.set_room(endpoint.clone())?;
        let connect = async {
            let conn = endpoint
                .connect(addr.into(), NAME)
                .map_err(error)?
                .await
                .map_err(error)?;
            let (mut send, mut recv) = conn.open_bi().await.map_err(error)?;
            write_frame(&mut send, invite.key.as_bytes()).await?;
            if read_frame(&mut recv).await? != b"Backrooms-LAN/1" {
                return Err("Unsupported LAN server".into());
            }
            Ok::<_, String>((conn, send, recv))
        };
        let (conn, send, recv) = match timeout(TIMEOUT, connect).await {
            Ok(Ok(stream)) => stream,
            Ok(Err(err)) => {
                self.clear_room(id);
                return Err(err);
            }
            Err(_) => {
                self.clear_room(id);
                return Err("LAN handshake timed out".into());
            }
        };
        let lan = self.clone();
        tokio::spawn(async move {
            lan.peer(id, "host".into(), conn, send, recv, emit, true)
                .await;
        });
        Ok("host".into())
    }

    async fn peer(
        &self,
        id: Uuid,
        peer: String,
        conn: Connection,
        mut send: SendStream,
        mut recv: RecvStream,
        emit: Emit,
        guest: bool,
    ) {
        let (tx, mut rx) = mpsc::channel::<Vec<u8>>(64);
        {
            let mut guard = self.room.lock().unwrap();
            let Some(room) = guard.as_mut().filter(|room| room.id == id) else {
                conn.close(0_u8.into(), b"room closed");
                return;
            };
            room.peers.insert(peer.clone(), tx);
        }
        emit(Event {
            kind: "connect",
            peer: peer.clone(),
            data: None,
        });
        let reader = async {
            let mut window = Instant::now();
            let (mut packets, mut bytes) = (0, 0);
            loop {
                let bytes_read = read_frame(&mut recv).await?;
                if window.elapsed() >= Duration::from_secs(1) {
                    (packets, bytes) = (0, 0);
                    window = Instant::now();
                }
                packets += 1;
                bytes += bytes_read.len();
                if packets > 90 || bytes > 384 * 1024 {
                    return Err::<(), String>("LAN peer sent too much data".into());
                }
                let data = serde_json::from_slice(&bytes_read).map_err(error)?;
                emit(Event {
                    kind: "message",
                    peer: peer.clone(),
                    data: Some(data),
                });
            }
        };
        let writer = async {
            while let Some(bytes) = rx.recv().await {
                write_frame(&mut send, &bytes).await?;
            }
            Ok::<_, String>(())
        };
        tokio::select! { _ = reader => {}, _ = writer => {} }
        conn.close(0_u8.into(), b"game connection closed");
        {
            let mut active = self.room.lock().unwrap();
            let Some(room) = active.as_mut().filter(|room| room.id == id) else {
                return; // Local close or a newer game already replaced this room.
            };
            room.peers.remove(&peer);
            if guest {
                *active = None;
            }
        }
        emit(Event {
            kind: "disconnect",
            peer,
            data: None,
        });
    }

    pub fn send(&self, peer: Option<&str>, data: &Value) -> Result<()> {
        let buf = serde_json::to_vec(data).map_err(error)?;
        if buf.len() > MESSAGE_MAX {
            return Err("LAN message is too large".into());
        }
        let guard = self.room.lock().unwrap();
        let room = guard.as_ref().ok_or("LAN is not connected")?;
        if let Some(peer) = peer {
            room.peers
                .get(peer)
                .ok_or("LAN peer disconnected")?
                .try_send(buf)
                .map_err(error)?;
        } else {
            for tx in room.peers.values() {
                let _ = tx.try_send(buf.clone());
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn collector() -> (Emit, mpsc::UnboundedReceiver<Event>) {
        let (tx, rx) = mpsc::unbounded_channel();
        (
            Arc::new(move |event| {
                let _ = tx.send(event);
            }),
            rx,
        )
    }

    #[tokio::test]
    async fn real_quic_room_exchanges_bidirectional_json_and_disconnects() {
        let (host, guest) = (Lan::default(), Lan::default());
        let (hemit, mut h) = collector();
        let (gemit, mut g) = collector();
        let info = host.host(0, hemit).unwrap();
        guest
            .join(&format!("127.0.0.1:{}", info.port), &info.invitation, gemit)
            .await
            .unwrap();
        let h_conn = timeout(TIMEOUT, h.recv()).await.unwrap().unwrap();
        assert_eq!(h_conn.kind, "connect");
        assert_eq!(
            timeout(TIMEOUT, g.recv()).await.unwrap().unwrap().peer,
            "host"
        );
        guest.send(Some("host"), &json!({"n": 42})).unwrap();
        assert_eq!(
            timeout(TIMEOUT, h.recv()).await.unwrap().unwrap().data,
            Some(json!({"n": 42}))
        );
        host.send(Some(&h_conn.peer), &json!({"accepted": true}))
            .unwrap();
        assert_eq!(
            timeout(TIMEOUT, g.recv()).await.unwrap().unwrap().data,
            Some(json!({"accepted": true}))
        );
        guest.close();
        assert_eq!(
            timeout(TIMEOUT, h.recv()).await.unwrap().unwrap().kind,
            "disconnect"
        );
        host.close();
    }

    #[tokio::test]
    async fn rejects_bad_pairing_identity_and_non_lan_targets() {
        let (host, guest) = (Lan::default(), Lan::default());
        let (hemit, mut h) = collector();
        let (gemit, _) = collector();
        let info = host.host(0, hemit).unwrap();
        let target = format!("127.0.0.1:{}", info.port);
        let mut invite: Invite =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(&info.invitation).unwrap()).unwrap();
        invite.key = Uuid::new_v4().simple().to_string();
        let wrong_key = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&invite).unwrap());
        assert!(guest
            .join(&target, &wrong_key, gemit.clone())
            .await
            .is_err());
        let another = Lan::default();
        let (aemit, _) = collector();
        let other_invite = another.host(0, aemit).unwrap();
        assert!(guest
            .join(&target, &other_invite.invitation, gemit.clone())
            .await
            .is_err());
        assert!(guest
            .join("8.8.8.8:443", &info.invitation, gemit)
            .await
            .is_err());
        assert!(h.try_recv().is_err());
    }
}
