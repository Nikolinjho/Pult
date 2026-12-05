# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities privately through the repository's
GitHub security advisories ("Report a vulnerability" on the Security tab). Do
not open a public GitHub issue for a suspected vulnerability.

Include as much of the following as you can:

- the affected component (server, host daemon, app, desktop app, CLI, the optional
  cloud relay, or a plugin) and version or commit
- steps to reproduce, or a proof of concept
- the impact you expect an attacker could achieve

## Supported versions

Fixes land on `main` and ship in the next release of `pult-app` and the desktop
app. Only the latest release is supported.

## Scope

Pult's server binds to loopback by default, and its local HTTP API is
unauthenticated by design: anyone who can reach it can run commands on the
host. Exposing it with `--server-bind-host 0.0.0.0` on an untrusted network is
documented as unsafe (see [docs/multiple-devices.md](docs/multiple-devices.md)).
Reports that a process on the same machine, or a peer the user chose to expose
the API to, can drive Pult are out of scope. Ways for a web page, a remote party,
or an untrusted repository to reach or drive a Pult server, host daemon, or cloud
relay route are in scope.
