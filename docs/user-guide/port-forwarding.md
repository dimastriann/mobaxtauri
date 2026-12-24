# Port forwarding

MobaXTauri can create local, dynamic SOCKS5, and remote port forwards through an active SSH session. Forwards live for the session lifetime and are removed on disconnect.

## Open Tunnels

1. Connect an SSH session and make it the active tab.
2. Open the **Tunnels** panel in the sidebar.
3. Choose a **Tunnel kind** and add the forward.

If no connected SSH session is active, the panel says **Connect to an SSH session to add tunnels.**

## Tunnel kinds

| Kind | What it does | Fields |
| :--- | :--- | :--- |
| **Local** (default) | Binds `127.0.0.1:<port>` locally and forwards connections to a target host/port through the SSH server | **Port** (local bind port; empty = automatic), target host (default `127.0.0.1`), target port |
| **Dynamic (SOCKS5)** | Starts a local SOCKS5 proxy on `127.0.0.1:<port>`; each CONNECT opens a `direct-tcpip` channel through SSH | **Port** (local bind port; empty = automatic) |
| **Remote** | Asks the SSH server to listen on a server port and forward inbound connections to a local target | Server listen host (default `127.0.0.1`), **Port** (server port; empty = server-assigned), local target host (default `127.0.0.1`), local port |

Actions:

- **Add Local Forward** for Local
- **Add SOCKS5 Proxy** for Dynamic
- **Add Remote Forward** for Remote

An empty bind port requests port `0` (automatic assignment). The actual port appears in the forward list after creation. Invalid port numbers show **Invalid port**; missing target details show **Enter a target host and port** or **Enter a local target host and port**.

## Manage forwards

The list is filtered to the active session:

- Dynamic: `socks5://127.0.0.1:<port>` with label **SOCKS5 proxy**
- Local: `127.0.0.1:<port> → targetHost:targetPort` with label **Local forward**
- Remote: `listenHost:listenPort → localHost:localPort` with label **Remote forward**

Select the remove button on a row to stop the forward (no confirmation). The local listener or remote listen request is released. Forwards are scoped to the session and are removed when the session disconnects.

## Example uses

### Reach a remote service on localhost

Add a **Local** forward with local port `5432`, target host `db.internal`, target port `5432`. Traffic to `127.0.0.1:5432` goes through the SSH host to `db.internal:5432`.

### Browse through a SOCKS5 proxy

Add a **Dynamic** forward on port `1080`. Configure an application to use SOCKS5 host `127.0.0.1` and port `1080`. The built-in SOCKS5 server supports no-authentication CONNECT for IPv4, domain names, and IPv6.

### Expose a local service to the server

Add a **Remote** forward with server listen host `127.0.0.1`, server port `8080`, local target host `127.0.0.1`, and local port `3000`. Connections to the server's `127.0.0.1:8080` are forwarded to your local port `3000`.

## Limitations

- The local and dynamic listener binds to `127.0.0.1` only.
- The SOCKS5 proxy supports CONNECT with no authentication; it does not implement BIND or UDP ASSOCIATE.
- Forwards are not persisted across app restarts.
- Firewall or `GatewayPorts` restrictions on the SSH server can prevent remote forwarding.
