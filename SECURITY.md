# Security policy

## Reporting a vulnerability

Please report a vulnerability **privately**, with GitHub's private vulnerability reporting:
<https://github.com/pskaushik91/pramaan-mcp/security/advisories/new>. Do not open a public issue or a pull request for it.

Say which version you used, what you did, what happened and what you expected. Do not attach data you cannot share:
made-up files that show the problem are enough. You will get an answer within a few days, and the fix is released as a
patch version with the report credited, unless you prefer otherwise.

## What Pramaan does and does not do

Pramaan runs on your computer. It reads only the folders you allow, writes only new Excel, JSON and setup files there,
makes no network requests and keeps no data after it stops (see [PRIVACY.md](PRIVACY.md)). The problems that matter most
are therefore: reading or writing outside an allowed folder, overwriting or changing a file, a file that crashes or
exhausts the server, and any network use. The review of these is in [docs/security-review.md](docs/security-review.md).

## Supported versions

The latest minor version of the current major version gets security fixes. Before 1.0.0, the latest release candidate
does.
