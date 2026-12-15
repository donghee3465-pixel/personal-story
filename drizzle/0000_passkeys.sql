CREATE TABLE accounts (id TEXT PRIMARY KEY NOT NULL);
--> statement-breakpoint
CREATE TABLE credentials (id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES accounts(id), public_key TEXT NOT NULL, counter INTEGER NOT NULL, name TEXT NOT NULL, created TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX credentials_owner ON credentials(owner);
--> statement-breakpoint
CREATE TABLE challenges (id TEXT PRIMARY KEY NOT NULL, purpose TEXT NOT NULL, challenge TEXT NOT NULL, owner TEXT, name TEXT, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX challenges_expiry ON challenges(expires);
--> statement-breakpoint
CREATE TABLE sessions (id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES accounts(id), expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX sessions_expiry ON sessions(expires);
--> statement-breakpoint
CREATE TABLE notes (owner TEXT NOT NULL REFERENCES accounts(id), position INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner, position));
