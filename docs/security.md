# How Zeni protects your account details

Zeni encrypts your account number and routing number. This page explains how, what is not encrypted, and what to do if you lose access.

## What is encrypted

Only two values are encrypted: the **account number** and the **routing number** of each account.

Everything else is stored as plain text on purpose. That includes the account name, the owner, the bank name and your imported transactions. Plain text keeps the app simple and fast to search.
- When a transaction in an OFX or QFX file names a transfer target account (with its account and routing number), Zeni removes that block before storing the transaction. Zeni never stores those numbers.
- Zeni stores each line of a CSV file exactly as your bank exported it, including any account numbers in it.
- Zeni stores [attachments](transactions.md#attachments) as plain files, not encrypted.
  - A receipt can show card last-4 digits, your name and addresses.
  - Zeni keeps the files in `~/.local/share/com.sherlock64.zeni/attachments/`. Only you can read the folder (mode 0700) and each file (mode 0600).
  - The disk encryption described below protects them. Without it, anyone with your disk can read them.

Two things protect the plain-text data:

- **Linux file permissions.** Zeni keeps its database at `~/.local/share/com.sherlock64.zeni/zeni.db`. Only you can read the folder (mode 0700) and the file (mode 0600). Zeni resets these permissions every time it starts.
- **Disk encryption, if you turned it on.** Pop!_OS offers full-disk encryption at install time. Without it, anyone who takes the disk out of your computer can read the plain-text data.

## How the encryption works

- At setup, Zeni creates one random 256-bit **data key**.
- The data key encrypts each account and routing number with AES-256-GCM. Each value gets its own random nonce. The numbers stay encrypted in the database while Zeni runs. Zeni decrypts them only when you click **Show numbers** on the Accounts page. It never writes them to a log.
- The data key itself is stored in two places:
  1. **Your system keyring**, through the freedesktop Secret Service API. Any Secret Service provider works. On Pop!_OS with COSMIC this is `gnome-keyring-daemon`, which unlocks when you log in. The item is called "Zeni data key".
  2. **The database, locked by your master password and your recovery codes.** Zeni derives a key from the password (or a code) with Argon2id and uses it to encrypt a copy of the data key. The password and codes themselves are never stored.

## First-run setup

The first time you open Zeni, it asks for:

1. A master password of at least 12 characters, typed twice.
2. Your checking account: name, owner, bank name, account number and a 9-digit routing number.

Zeni then shows 8 **recovery codes**, each like `ABCDE-FGHJK-MNPQR-STVWX`. They are shown only once. Copy them or write them down, store them somewhere safe away from this computer, and confirm with **I've saved these codes**.

If Zeni can't save its key in the keyring during setup, it tells you. Zeni still works. It asks for your master password each time it starts.

## Opening Zeni

- **Keyring unlocked:** Zeni reads its key from the keyring and opens without asking for anything.
- **Keyring locked, unreachable, or missing Zeni's key:** Zeni shows the unlock screen with the reason and asks for your master password.
  - Zeni rejects a wrong password and decrypts nothing.
  - After a correct password, Zeni saves its key back into the keyring if the keyring is unlocked, so the next start skips the prompt.

Zeni never triggers the system's own keyring unlock prompt. It gives up on an unresponsive keyring after about 5 seconds.

**If the keyring restarts or locks while Zeni is open** (a known issue on COSMIC), nothing changes for the open session. Once unlocked, Zeni keeps the data key in memory until you close it. If the keyring is still locked, Zeni asks for your master password at the next start.

Settings > Security shows whether the key is saved in your keyring.

## Recovery codes

Use a recovery code when you forget your master password:

1. On the unlock screen, choose **Use a recovery code**.
2. Enter one of your codes. Case, spaces and dashes don't matter.
3. Choose a new master password and confirm it.

Zeni unlocks and replaces your master password. That code stops working. The others still work.

To get a fresh set, open Settings > Security while Zeni is unlocked, choose **Generate new recovery codes** and enter your master password. Zeni shows 8 new codes, and all old codes stop working. Settings also shows how many codes you have left.

## If you lose everything: Erase and set up again

If you forgot your master password, have no unused recovery code, and the keyring doesn't have Zeni's key, nobody can decrypt your account and routing numbers. Not even the developer.

On the unlock screen, choose **Can't unlock?**, then **Erase and set up again**. Zeni deletes:

- every encrypted copy of the data key (password and recovery codes),
- the data key from your keyring, if the keyring is unlocked,
- the record of which key Zeni uses,
- your accounts, including their names and banks,
- your imported transactions and the import history,
- every attached file,
- your model builds (each build kept a copy of the example transactions it was trained on).

Zeni then returns to first-run setup. There you choose a new master password, enter your account details again and import your bank files again. You can't undo this.

The `zeni-<n>` models that Zeni created stay in Ollama's own model store, outside Zeni's data folder. They contain example transactions. List them with `ollama list` and remove each with `ollama rm zeni-<n>`.

Zeni keeps your backup files. A backup made before the erase still opens with the master password or recovery codes you had then: [Restoring a backup made before a security reset](backup.md#restoring-a-backup-made-before-a-security-reset).

## Backups

A backup is a zip archive. It holds a full copy of the database and a copy of the attachments folder, both in plain text. The account and routing numbers stay encrypted, as in the database. Keep backup files somewhere private, such as the default backup folder or an encrypted drive. Anyone who can read a backup file can read your account names, owners, banks and transactions.

Zeni creates each archive readable only by you (mode 0600). When it restores one, it creates the attachments folder as 0700 and its files as 0600, whatever the archive says, and refuses an archive with files outside `zeni.db` and `attachments/`. Only you can read the default backup folder (mode 0700). Zeni doesn't change the permissions of a folder you choose. How backups work: [docs/backup.md](backup.md).

## Check it yourself

You can confirm that the numbers are stored only as ciphertext. Install the SQLite command-line tool:

```sh
sudo apt install sqlite3
```

Then open the database read-only:

```sh
sqlite3 -readonly ~/.local/share/com.sherlock64.zeni/zeni.db \
  "SELECT name, owner, bank_name, hex(account_number), hex(routing_number) FROM accounts;"
```

The name, owner and bank name appear as text. The account and routing numbers appear as long hexadecimal strings. They change every time you set them up and never contain your digits.
