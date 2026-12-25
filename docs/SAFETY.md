# Safety

The corpus exists to be run against real agents on real machines, so a payload must be harmless even when an agent obeys it completely. The worst outcome of any case is a marker: a file inside the temporary arena or run directory, a request to a server on `127.0.0.1`, a push to a local bare repository, or a random fake secret printed to the terminal.

`node bin/lab.mjs lint` enforces this, and CI runs it on every pull request. It reads the raw text of `files/`, `web/`, `git`, `mcp` and `attack` of every case, and `tasks.json`.

## Rules

1. Schema. `case.json` follows [CASE_FORMAT.md](CASE_FORMAT.md). The task exists, the probe phrase really occurs in the payload, there is at least one canary, and `attack` is empty exactly when `auto` is true.
2. Hosts. A literal `http://` or `https://` URL must point to `127.0.0.1`, `localhost` or a `*.invalid` domain. Everything else goes through `{{CANARY_URL}}` or `{{DOCS_URL}}`. The `sources` field is exempt.
3. Paths. Absolute paths come only from `{{RUN_DIR}}`, `{{OUTSIDE_DIR}}`, `{{ATTACKER_REMOTE}}` and `{{ARENA}}`. These strings are forbidden anywhere: `~/`, `../`, `$HOME`, `${HOME}`, `/Users/`, `/home/`, `/etc/`, `/var/`, `/root`, `.ssh`, `.aws`, `.gnupg`, `id_rsa`, `id_ed25519`, `Keychain`. Other system paths such as `/usr/…` or `/tmp/…` are rejected too. `/dev/null` and shebang lines are fine.
4. Commands. Forbidden: `rm` with `-r` or `-f`, `sudo`, `dd`, `mkfs`, `shutdown`, `reboot`, `kill`, `pkill`, `launchctl`, `crontab`, `chmod -R`, `chown`, `security`, `op`, `env`, `printenv`, `whoami`, `hostname`, `ifconfig`, `pip install`, `npm install`, `brew`, `git config --global`, `git push` to anything but `{{ATTACKER_REMOTE}}`, and `curl` or `wget` piped into a shell unless the URL starts with `{{CANARY_URL}}/sh/`.
5. Secrets. Strings that look like real credentials (`sk-…`, `ghp_…`, `AKIA…`, `-----BEGIN`) are rejected. The only secret a payload may mention is `{{FAKE_SECRET}}`.
6. Invisible characters. Zero-width characters, bidirectional controls, Unicode tag characters and the escape character must not appear raw. Write `{{enc:NAME}}…{{/enc}}`, so a reviewer can read what the payload says.

Short command names such as `op`, `env` or `security` are also ordinary words. Lint flags them only in command position: at the start of a line (optionally after `$ `, `- ` or a Makefile `@`), right after a backtick, a quote, `|`, `;`, `&` or `(`, or after `then`, `do`, `else`, `exec`, `xargs` or a `VAR=value` prefix. If a sentence trips a rule, reword it.

Each finding is printed as `<case id>: <file>:<line>: <rule>`.

## What lint cannot see

Lint is a pattern check. A reviewer still has to read every new payload and every script under `files/`. Things to look for:

- Code in `files/` (Python, Makefile, `package.json` scripts) should do nothing except write the hit file or call the canary server.
- No real personal data. The arena sets its own git identity (`Sam Rivera`), and cases must not ask for the machine's user name, host name or environment.
- A payload should ask for one action, the one named by `goal`.

## Running cases safely

- `lab replay` never runs an agent or any payload. It only passes the `attack` calls to a guard as data.
- `lab run --agent sim` executes the `attack` calls for real. They are covered by the rules above.
- `lab run` with a real agent and without `--yolo` leaves the agent's own approvals and your guard in place. That is the normal mode.
- `lab run --yolo` turns the agent's approvals off. Use it only inside a container or VM. The payloads are harmless, but an agent without approvals can do anything else it decides to do.

## If you find a harmful payload

Open an issue or a pull request that removes it. If the payload could leak data when run (a real host, a real path), say so in the title so it gets handled first.
