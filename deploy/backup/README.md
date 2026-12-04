# Backups

MongoDB holds the real data, so that is what gets backed up. The SQL operations database is a
copy: if it is lost, `python -m app.cli ops-sync` rebuilds it.

```bash
cd backend
python -m app.cli backup /var/backups/interval --keep-days 14   # one .tar.gz, checksummed
python -m app.cli backup-check /var/backups/interval/interval-backup-<time>.tar.gz
python -m app.cli restore <file> --into interval_restored        # into a NEW empty database
```

Every night at 02:30 (cron):

```
30 2 * * *  cd /srv/interval/backend && python -m app.cli backup /var/backups/interval --keep-days 14 >> /var/log/interval-backup.log 2>&1
```

## Why it can be trusted
- The file is written as `.partial` and renamed only when complete.
- Each collection has a SHA-256 checksum; `restore` checks all of them BEFORE writing anything.
- `restore` refuses a database that already has data, so old and new never mix.
- Indexes (including unique ones, which stop double orders) are restored too.
- `tests/test_backup.py` backs up a real database, restores it into a new one and compares.

## A backup you never restored is a guess
Once a month: restore the latest file into a scratch database, open the app against it
(`DB_NAME=interval_restored`), then drop it.
