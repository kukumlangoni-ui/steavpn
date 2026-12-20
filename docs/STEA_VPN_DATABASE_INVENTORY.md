# STEA VPN Database Inventory

Generated: 2026-08-15T10:03:45.591Z

Query mode: READ-ONLY (SELECT / SHOW only)

## Connection

- Host: 127.0.0.1
- Port: 3306
- User: root
- Server version: `12.3.2-MariaDB`
- Current user: `root@localhost`
- Connection time: `Sat Aug 15 2026 18:03:45 GMT+0800 (China Standard Time)`
- Selected database: `steavpn_dev`
- Session DB context: `steavpn_dev`
- Global tz: `SYSTEM`; Session tz: `SYSTEM`

## Tables

| Table | Rows (approx) | Engine | Collation |
|---|---|---|---|
| `audit_logs` | 9 | InnoDB | utf8mb4_unicode_ci |
| `schema_migrations` | 1 | InnoDB | utf8mb4_unicode_ci |
| `users` | 1 | InnoDB | utf8mb4_unicode_ci |

### Table `audit_logs`

#### Columns

| Name | Type | Nullable | Key | Default | Extra |
|---|---|---|---|---|---|
| `id` | bigint(20) unsigned | NO | PRI | NULL | auto_increment |
| `event_type` | varchar(64) | NO | MUL | NULL |  |
| `actor_user_id` | bigint(20) unsigned | YES | MUL | NULL |  |
| `target_user_id` | bigint(20) unsigned | YES |  | NULL |  |
| `safe_identifier_hash` | varchar(64) | YES |  | NULL |  |
| `ip_hash` | varchar(64) | YES |  | NULL |  |
| `metadata` | longtext | YES |  | NULL |  |
| `created_at` | datetime(6) | NO |  | current_timestamp(6) |  |

#### Indexes

| Index | Unique | Columns |
|---|---|---|
| `ix_audit_actor` | No | actor_user_id, created_at |
| `ix_audit_event_time` | No | event_type, created_at |
| `PRIMARY` | Yes | id |

### Table `schema_migrations`

#### Columns

| Name | Type | Nullable | Key | Default | Extra |
|---|---|---|---|---|---|
| `version` | varchar(16) | NO | PRI | NULL |  |
| `name` | varchar(255) | NO |  | NULL |  |
| `applied_at` | datetime(6) | NO |  | current_timestamp(6) |  |

#### Indexes

| Index | Unique | Columns |
|---|---|---|
| `PRIMARY` | Yes | version |

### Table `users`

#### Columns

| Name | Type | Nullable | Key | Default | Extra |
|---|---|---|---|---|---|
| `id` | bigint(20) unsigned | NO | PRI | NULL | auto_increment |
| `email` | varchar(255) | NO | UNI | NULL |  |
| `password_hash` | varchar(255) | NO |  | NULL |  |
| `role` | enum('user','admin','superAdmin') | NO | MUL | 'user' |  |
| `status` | enum('active','suspended','disabled') | NO |  | 'active' |  |
| `auth_version` | int(11) | NO |  | 1 |  |
| `last_login_at` | datetime(6) | YES |  | NULL |  |
| `created_at` | datetime(6) | NO |  | current_timestamp(6) |  |
| `updated_at` | datetime(6) | NO |  | current_timestamp(6) | on update current_timestamp(6) |

#### Indexes

| Index | Unique | Columns |
|---|---|---|
| `ix_users_role_status` | No | role, status |
| `PRIMARY` | Yes | id |
| `ux_users_email` | Yes | email |

## Inventory summary

- Server reachable: **YES**
- Total user tables: **3**
- Contains `users` table: **YES**
- Contains `audit_logs` table: **YES**
- Contains `orders` table: NO
- Contains `plans` table: NO
- Contains `payments` table: NO
- Contains `subscriptions` table: NO
- Contains `vpn_nodes` / `servers` / `peers`: none
- Users table count: total=1, admins/superAdmin=1, active=1
