# Deploy checklist

## Before a release

- [ ] `npm run verify` passes on a clean checkout (`typecheck`, `lint`, `format:check`, `test`, `build`).
- [ ] `npm audit --omit=dev` reports no high or critical findings.
- [ ] A signed-in smoke test passes against the built server: sign in, send a message, stop a reply,
      reload mid-reply and confirm it reattaches, export a chat, delete a chat.
- [ ] A restart during a reply leaves one `status=interrupted` message and no non-terminal generation.
- [ ] `npm run backup -- --out ./backups/<date>` completed, and `npm run backup -- verify --from ./backups/<date>` reports every file verified.
- [ ] A restore has been rehearsed against a scratch directory (`restore --from <dir> --data-dir /tmp/restore-check`) and one conversation loaded from it, not just taken.
- [ ] `data/_system/providers.json` is treated as secret material in the backup.
- [ ] The instance has at least two active admins.
- [ ] `COOKIE_SECURE` is set and the app is reachable only through HTTPS (the server refuses to boot
      on a public interface over plain HTTP without `ALLOW_INSECURE_HTTP=true`).

## Container posture

- [ ] Runs as a non-root user (image user `node`).
- [ ] Read-only root filesystem, with `DATA_DIR` as the only writable mount.
- [ ] `--security-opt no-new-privileges`.
- [ ] All capabilities dropped.
- [ ] Published on loopback only (`127.0.0.1:3000:3000`), behind a TLS terminator.
- [ ] Memory and CPU limits set; one replica, never scaled out (one process per data directory).
- [ ] `HEALTHCHECK` hits `/api/health`.

## Rollback triggers

Roll back the release, do not patch forward in place, if any of these are true within the first hour:

| Trigger                                                                    | Why                                                           |
| -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Any conversation file is reported unreadable after upgrade                 | canonical data integrity                                      |
| 500s above 1 % of requests                                                 | error budget                                                  |
| `PROVIDER_ERROR` above 20 % with a healthy model server                    | transport regression                                          |
| Sign-in failure rate jumps while the password is known good                | auth regression                                               |
| Any response includes a provider key, a session token or a filesystem path | security regression, roll back immediately and rotate the key |

Rollback procedure: stop the container, restore the previous image tag, keep `data/` in place, check
`/api/health`, then load one known conversation, confirm its messages and that sending still works.

## Upgrade notes

- Format changes to chat Markdown require a `formatVersion` bump and a migration path; none exist yet,
  so any change to `shared/chat-format.ts` is a data migration and needs a plan.
- Deleting `data/<user>/index/` and `data/_system/users.index.json` is always safe: both are derived
  and rebuild at startup or from Admin → Maintenance.
