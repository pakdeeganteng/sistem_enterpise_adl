# Rancangan Arsitektur Autentikasi

Status: The current implementation is described in
[`auth-service/README.md`](../auth-service/README.md). Public registration
creates `visitor` accounts only; `admin` accounts are created from an
operator-authorized terminal with `npm run admin:provision`. The Auth Service
owns identity and refresh sessions in a separate PostgreSQL 16 database.
No default or dummy account is created.

The original audit/planning notes below predate implementation and are kept
only as historical context. Where they conflict with the current Auth Service,
Gateway, Compose files, or README, the implementation is authoritative.

## Current implementation and migration notes

- Auth users have UUID primary keys and the database constraint allows only
  `visitor` and `admin`. A forward migration converts legacy `user` roles to
  `visitor`, adds hashed one-use email-verification/password-reset token
  tables, and an audit log. It does not truncate or reset any service database.
- Registration normalizes email, validates input, hashes passwords with
  Argon2id, and assigns `visitor` on the server. An extra `role` field is
  rejected. Admin provisioning prompts for the password without exposing it
  in process arguments and stores no plaintext.
- RS256 access tokens last 15 minutes. Refresh tokens rotate and are stored
  hashed; browser access tokens remain in memory, while refresh cookies are
  HttpOnly and SameSite (Secure is enabled for production).
- Gateway RBAC protects product mutations and order management. Cart, Order,
  and Review mutations use the verified identity forwarded by Gateway;
  visitors are restricted to their own records.
- Admin routes include user listing/status control and access to all orders.
  The admin dashboard can disable/enable accounts but cannot grant admin role.
- Email verification and password reset are not enabled because SMTP is not
  configured. Their token tables are preparatory only.
- Migration execution, live-account login, and live browser registration must
  be reported from actual run results; unit tests with in-memory repositories
  do not prove database-backed login.

## Dasar faktual dari repository

- Gateway saat ini mem-proxy `/products`, `/carts`, `/reviews`, dan `/orders`;
  tidak ada route autentikasi. [gateway/index.js](../gateway/index.js#L27)
- Compose menjalankan empat domain service dan Gateway. Auth Service khusus
telah disetujui; scaffold Auth Service kini ada di repository, tetapi belum
diwire ke Compose dan belum memiliki endpoint.
  [docker-compose.yml](../docker-compose.yml#L16)
- Product memakai MySQL dan skema product. [product DB config](../product-service/config/db.js#L5)
  [product schema](../product-service/database/init.sql#L1)
- Cart memakai PostgreSQL dan memiliki `cart_items.user_id`, tetapi migrasinya
  tidak membuat tabel `users`. [Compose Cart DB](../docker-compose.yml#L44)
  [cart migration](../cart-service/database/migrations/2026_10_11_020906_create_cart_items_table.php#L14)
- Review memakai MongoDB dan menyimpan `user_id` pada dokumen review, bukan
  kredensial pengguna. [review DB config](../review-service/app/database.py#L15)
  [review model](../review-service/app/models/review_model.py#L12)
- Order memakai SQLite di Compose. Satu-satunya migrasi tabel `users` yang
  ditemukan adalah scaffold Laravel di Order; guard yang ada adalah session
  `web`. [Compose Order DB](../docker-compose.yml#L98)
  [users migration](../order-service/database/migrations/0001_01_01_000000_create_users_table.php#L14)
  [Order auth config](../order-service/config/auth.php#L42)
- Model User Order memiliki email unik dan password yang di-hash oleh cast
  Laravel, tetapi seeder/factory-nya adalah data scaffold, bukan sistem akun
  lintas service. [users migration](../order-service/database/migrations/0001_01_01_000000_create_users_table.php#L17)
  [User model](../order-service/app/Models/User.php#L29)
  [Database seeder](../order-service/database/seeders/DatabaseSeeder.php#L20)
- `bcryptjs` dan `jsonwebtoken` ada sebagai dependency Gateway, tetapi tidak
  ada implementasi autentikasi yang menggunakannya. [gateway package](../gateway/package.json#L15)
- Client frontend sudah mengharapkan `res.data.token` dan `res.data.user` saat
  login, serta `res.data` untuk profil. [AuthProvider](../ecommerce-ui/src/auth/AuthProvider.jsx#L47)
  [authApi](../ecommerce-ui/src/api/authApi.js#L8)
- Token saat ini disimpan di `localStorage`. [tokenStore](../ecommerce-ui/src/auth/tokenStore.js#L5)

## 1. Identity ownership

**Keputusan disetujui:** Auth Service khusus menjadi pemilik tunggal identitas,
kredensial, dan sesi refresh. Auth Service akan menjadi satu-satunya sumber
user yang otoritatif. Gateway hanya merutekan request autentikasi dan menjadi
pintu masuk publik; Gateway bukan pemilik akun. Saat ini baru scaffold
konfigurasi/migration, belum ada server endpoint atau database Auth.

Database otoritatif harus dimiliki Auth Service. Order `users` tidak akan
digunakan sebagai sumber identitas; ia bagian dari scaffold Laravel dan
database Order terpisah. Cart juga tidak memiliki migrasi tabel `users`.

**Keputusan disetujui:** UUID opaque yang dibuat oleh Auth Service dan tidak
berubah selama umur akun. Cart saat ini menyimpan `user_id` sebagai integer,
Order memakai ID integer, dan validasi Review saat ini juga meminta integer.
Migrasi data/kolom memerlukan pemetaan akun historis yang belum tersedia;
strategi backfill tetap harus diselesaikan sebelum integrasi domain.

## 1.1 Pilihan database

**Database yang disetujui: PostgreSQL 16** untuk database Auth Service.
Database akun dan sesi refresh bersifat relasional: unique constraint untuk
email/token, foreign key untuk sesi, serta transaksi diperlukan agar rotasi
refresh token berlangsung atomik. Image PostgreSQL 16 tersedia lokal dan
digunakan di Compose untuk Cart
([docker-compose.yml](../docker-compose.yml#L57)); MySQL digunakan Product,
MongoDB Review, dan SQLite Order.

Ini adalah pilihan engine untuk rancangan, bukan database Auth yang sudah ada.
PostgreSQL pada Compose saat ini bernama `cart-db` dan dimiliki Cart. Jangan
memakai database `cartdb` atau tabel Cart. Tidak ada PostgreSQL cluster bersama
yang didefinisikan repository. Pemeriksaan lokal menunjukkan tidak ada
container Compose yang sedang berjalan, dan `AUTH_DATABASE_URL` maupun
kredensial Auth DB tidak tersedia. `auth_db` belum dapat diverifikasi.
**Informasi infrastruktur masih diperlukan** untuk memastikan lokasi cluster,
database logis, role, dan kredensial khusus Auth. Jangan menambah container
database duplikat atau menghubungkan Auth secara diam-diam ke `cart-db`; jika
cluster tersebut tidak boleh dibagi, deployment owner harus menentukan
infrastruktur PostgreSQL Auth sebelum koneksi atau migration dijalankan.

### Skema yang dirancang (migration disiapkan, belum dijalankan)

- `users`: `id UUID PRIMARY KEY`, `email` yang sudah dinormalisasi huruf kecil
  dan memiliki unique index, `name`, `password_hash`, `status`,
  `email_verified_at` nullable, `created_at`, dan `updated_at`. Jangan simpan
  password mentah. `status` membedakan akun aktif, menunggu verifikasi, dan
  dinonaktifkan.
- `refresh_sessions`: `id UUID PRIMARY KEY`, `user_id UUID` foreign key,
  `family_id UUID`, `token_hash` unik, `issued_at`, `expires_at`, `revoked_at`,
  dan `replaced_by` nullable. Simpan hash token refresh, bukan token mentah.
- Rotasi melakukan pemeriksaan, pencabutan token lama, dan penciptaan token
  baru dalam satu transaksi. Pemakaian ulang token lama mencabut seluruh family
  sesi terkait.
- Field/audit tambahan seperti `last_used_at`, IP, atau user-agent hanya
  ditambahkan bila kebijakan privasi dan retensinya disetujui.
- Migration awal ada di
  [auth-service/migrations/20261205120000_create_users_and_refresh_sessions.js](../auth-service/migrations/20261205120000_create_users_and_refresh_sessions.js);
  belum diterapkan ke database mana pun.

## 2. Kontrak login dan profil

Semua endpoint autentikasi tersedia melalui Gateway. Kontrak sukses memakai
envelope `data`, selaras dengan pola API yang sudah dipakai dan akses data
frontend.

### `POST /auth/register`

Kontrak provisioning yang diusulkan:

```json
{
  "email": "user@example.com",
  "name": "User",
  "password": "secret"
}
```

Response `201`:

```json
{
  "data": {
    "user": {
      "id": "<stable-user-uuid>",
      "email": "user@example.com",
      "name": "User"
    }
  }
}
```

Tidak mengembalikan password/hash, refresh token, atau access token. Email
dinormalisasi sebelum pemeriksaan unique constraint. Untuk sementara endpoint
ini **tidak boleh menjadi pendaftaran anonim**: mekanisme caller provisioning,
kebijakan aktivasi akun, dan kebutuhan verifikasi email belum disetujui. Jika
produk memerlukan self-registration publik, tambahkan keputusan tentang
verifikasi email, delivery email, dan endpoint verifikasi sebelum membuka route.

### `POST /auth/login`

Request:

```json
{
  "email": "user@example.com",
  "password": "secret"
}
```

Email adalah identifier login yang telah disetujui; ini juga satu-satunya
identifier akun yang terlihat pada scaffold Order. Kolom `username` tidak
ditemukan.
Frontend saat ini menamai argumen login `username`, jadi nama/label tersebut
perlu diselaraskan menjadi email sebelum implementasi.

Response `200`:

```json
{
  "data": {
    "token": "<access-jwt>",
    "token_type": "Bearer",
    "expires_in": 900,
    "user": {
      "id": "<stable-user-uuid>",
      "email": "user@example.com",
      "name": "User"
    }
  }
}
```

`token` dan `user` memenuhi kontrak yang saat ini dibaca AuthProvider.
Refresh token **tidak** dikirim dalam JSON; server mengirimkannya sebagai
cookie HttpOnly. Nilai `expires_in: 900` berarti 15 menit, sesuai keputusan
yang disetujui.

### `GET /auth/me`

Wajib menerima `Authorization: Bearer <access-jwt>` yang valid.

Response `200`:

```json
{
  "data": {
    "id": "<stable-user-uuid>",
    "email": "user@example.com",
    "name": "User"
  }
}
```

Kredensial, hash password, refresh token, dan klaim internal tidak boleh
dimasukkan ke profil. Token tanpa subjek valid, invalid, atau expired harus
ditolak dengan `401`.

### `POST /auth/refresh`

Menerima refresh token hanya dari cookie HttpOnly yang valid, memeriksa sesi
dan status akun, mencabut token lama, lalu menerbitkan pasangan refresh baru
dan access JWT baru. Cookie refresh dibatasi ke path `/auth`, `HttpOnly`,
`Secure` di HTTPS, dan `SameSite` sesuai deployment.

Response `200`:

```json
{
  "data": {
    "token": "<new-access-jwt>",
    "token_type": "Bearer",
    "expires_in": 900
  }
}
```

Refresh token mentah hanya dikirim lewat `Set-Cookie`, tidak dalam JSON. Masa
berlaku refresh belum diputuskan.

### `POST /auth/logout`

Mencabut sesi refresh yang dikirim melalui cookie dan menghapus cookie.
Response `204 No Content`; pemanggilan berulang harus aman/idempotent. Access
JWT stateless yang sudah diterbitkan dapat tetap berlaku sampai maksimum 15
menit. Pencabutan access token seketika memerlukan denylist/introspection dan
belum termasuk keputusan yang disetujui.

### Format error

Pertahankan bentuk root `message` dan `errors` yang sudah dibaca pembungkus
HTTP frontend; tambahkan `code` stabil untuk penanganan programatis.

```json
{
  "code": "INVALID_CREDENTIALS",
  "message": "Email atau password tidak valid.",
  "errors": null
}
```

- Email yang tidak terdaftar dan password salah harus menghasilkan respons
  yang sama (`401`, `INVALID_CREDENTIALS`) agar keberadaan akun tidak bocor.
- Input malformed menghasilkan `422`, `code: "VALIDATION_ERROR"` dan `errors`
  per field tanpa memantulkan password.
- Token hilang, invalid, atau expired pada `/auth/me` menghasilkan `401` dengan
  pesan generik.
- Batas percobaan login menghasilkan `429`; kegagalan internal menghasilkan
  pesan generik `5xx`, tanpa stack trace atau detail database.
- Jangan mengembalikan hash, token rahasia, atau informasi apakah akun diblokir
  pada pesan login publik.

## 3. Token dan password

- Access token: JWT berlaku 15 menit, sesuai keputusan yang disetujui. Gunakan klaim minimal
  `sub` (UUID user), `iss`, `aud`, `iat`, `exp`, dan `jti`. Validator harus
  membatasi algoritma ke RS256 serta memeriksa issuer, audience, expiry, dan
  signature.
- Signing key harus tersedia hanya di backend melalui environment/secret
  management, tidak di bundle Vite atau repository. Untuk verifikasi oleh
  beberapa service, prefer signing key privat di identity provider dan public
  key/JWKS untuk verifiers. RS256 disetujui; lokasi key, rotasi, dan distribusi
  public key masih perlu disiapkan.
- Refresh token: token opaque berentropi tinggi; simpan hanya hash di
  penyimpanan identity, rotasi saat digunakan, tolak token lama setelah
  rotasi, dan dukung pencabutan per sesi.
- Karena refresh/logout memakai cookie, validasi `Origin` dan perlindungan
  CSRF harus ditetapkan selain `SameSite`; jangan mengandalkan CORS sebagai
  mekanisme autentikasi.
- `POST /auth/refresh` memakai cookie HttpOnly serta rotasi atomik;
  `POST /auth/logout` mencabut sesi refresh dan menghapus cookie. Masa berlaku
  refresh token belum ditentukan dan perlu persetujuan.
- Hash password: Argon2id sudah disetujui. Parameter memory/time/parallelism
  perlu benchmark pada target runtime. Dependency `argon2` sudah dipasang pada
  Auth Service; `bcryptjs` pada Gateway tidak digunakan untuk password Auth.

Environment berikut adalah **usulan nama**, bukan konfigurasi yang ditemukan:

| Variabel | Tujuan |
|---|---|
| `AUTH_SERVICE_URL` | Alamat upstream Auth Service untuk Gateway. |
| `AUTH_DATABASE_URL` | Koneksi PostgreSQL ke database Auth yang terisolasi; endpoint/credential belum tersedia. |
| `JWT_PRIVATE_KEY` | Kunci signing privat yang diinjeksi sebagai secret environment pada backend identity. |
| `JWT_PUBLIC_KEY` atau `JWT_JWKS_URL` | Kunci verifikasi untuk Gateway dan service yang memvalidasi token. |
| `JWT_ISSUER`, `JWT_AUDIENCE` | Identitas penerbit dan penerima token. |
| `JWT_ACCESS_TTL_SECONDS` | `900`, sesuai keputusan masa berlaku access token 15 menit. |
| `REFRESH_TOKEN_TTL_SECONDS` | Masa berlaku refresh; perlu keputusan. |
| `ARGON2_MEMORY_COST_KIB`, `ARGON2_TIME_COST`, `ARGON2_PARALLELISM` | Parameter Argon2id; benchmark dan nilai deployment perlu dikonfirmasi. |
| `CORS_ALLOWED_ORIGINS` | Origin frontend yang diizinkan, bukan wildcard. |
| `AUTH_COOKIE_SECURE`, `AUTH_COOKIE_SAMESITE`, `AUTH_COOKIE_DOMAIN` | Kebijakan cookie refresh; nilai dan domain perlu ditetapkan per deployment. |
| `AUTH_LOGIN_FAILURE_WINDOW_SECONDS`, `AUTH_LOGIN_BLOCK_SECONDS` | Limiter login 4 kegagalan per account/IP; bucket HMAC disimpan di PostgreSQL Auth agar berlaku lintas replica. Default jendela 900 detik dan blok 30 detik. |
| `AUTH_REGISTER_RATE_LIMIT` | Batas permintaan registrasi. |
| Provisioning caller credential | Belum diberi nama karena metode autentikasi provisioner belum disetujui. |

Jangan menyediakan private key atau secret ke variabel `VITE_*`, karena nilai
Vite terekspos ke browser.

## 4. Keamanan microservices

Gateway tetap menjadi pintu masuk publik dan meneruskan autentikasi ke identity
provider. Untuk Cart, Order, dan Review:

1. Verifikasi JWT di setiap service, atau gunakan mekanisme identitas antarservice
   yang disetujui dan tidak dapat dipalsukan oleh request publik.
2. Ambil identitas dari klaim `sub` yang sudah diverifikasi. Jangan gunakan
   `user_id` dari body, query, atau path sebagai otorisasi.
3. Terapkan pemeriksaan kepemilikan pada semua operasi baca/tulis; `user_id`
   hanya boleh diturunkan dari identitas terverifikasi.
4. Batasi akses langsung ke port service. Compose saat ini mempublikasikan port
   Product, Cart, Review, dan Order selain Gateway ([Compose Product](../docker-compose.yml#L20),
   [Compose Cart](../docker-compose.yml#L41), [Compose Review](../docker-compose.yml#L76),
   [Compose Order](../docker-compose.yml#L92)).
   Deployment perlu membatasi publikasi port tersebut atau memastikan kontrol
   autentikasi setara di service.
5. Ganti CORS wildcard Gateway dengan allowlist origin frontend. Saat ini
   Gateway memakai `cors()` tanpa opsi pembatas ([gateway/index.js](../gateway/index.js#L38)).

Ini penting karena Cart saat ini menerima `userId` pada route dan `user_id`
pada body ([cart routes](../cart-service/routes/api.php#L6),
[CartController](../cart-service/app/Http/Controllers/CartController.php#L38));
Order juga menerima `user_id` sebagai data order ([OrderController](../order-service/app/Http/Controllers/Api/V1/OrderController.php#L28)).

## 5. Kontrak frontend

Pertahankan bentuk context saat ini: `{ user, ready, notice, login, logout }`.
`login` membaca `data.token` dan `data.user`; `/auth/me` membaca `data`.
Tambahkan alur refresh tanpa mengekspos refresh token ke JavaScript.

**Strategi yang diusulkan:**

- Access token hanya berada di memori aplikasi, bukan `localStorage`.
- Refresh token berada di cookie `HttpOnly`, `Secure` pada deployment HTTPS,
  dan `SameSite` yang ditentukan sesuai kebutuhan deployment.
- Saat halaman dimuat ulang, frontend memanggil `/auth/refresh` dengan cookie,
  menyimpan access token baru di memori, lalu memulihkan user. Saat fetch
  lintas origin, request perlu `credentials: "include"` dan CORS perlu origin
  eksplisit serta credentials.
- Saat access token ditolak/expired, lakukan paling banyak satu refresh untuk
  request yang berjalan bersamaan; bila refresh gagal, bersihkan state lokal
  dan tampilkan notice login.
- `logout` memanggil `/auth/logout` untuk pencabutan server-side, lalu selalu
  membersihkan access token dan user lokal. Jika jaringan gagal, sesi lokal
  tetap dibersihkan; pencabutan server-side mungkin tertunda sampai expiry.

Ini memerlukan perubahan frontend di masa implementasi karena
`tokenStore.js` sekarang memakai `localStorage`. Cookie policy, domain, dan
dukungan credential lintas origin perlu persetujuan.

## 6. Strategi pengujian

Gunakan user fixture yang dibuat khusus untuk test dan dihapus/dirollback;
jangan bergantung pada seeder akun contoh untuk autentikasi.

| Kasus | Hasil yang diharapkan |
|---|---|
| Provisioning/register oleh caller berwenang | `201`, user baru dan ID stabil; tidak ada password/hash/token di response. |
| Provisioning/register oleh caller tanpa izin | Ditolak; tidak ada user dibuat. |
| Email duplikat saat provisioning | Error konsisten, tanpa mengembalikan data akun yang sudah ada. |
| Login email/password valid | `200`, access JWT, profil aman; password/hash tidak muncul. |
| Password salah | `401 INVALID_CREDENTIALS`, sama dengan respons email tidak ditemukan. |
| Email tidak ditemukan | `401 INVALID_CREDENTIALS`; tidak membocorkan keberadaan akun. |
| `/auth/me` tanpa token | `401`; tidak ada data profil. |
| Token invalid | `401`; tidak ada data profil. |
| Token expired | `401`; tidak ada data profil. |
| Refresh token valid | Token baru diterbitkan dan refresh token dirotasi. |
| Refresh token lama setelah rotasi | Ditolak; tidak menerbitkan access token. |
| Refresh token dicabut/logout | Refresh berikutnya ditolak; cookie dibersihkan. |
| Refresh token expired | Ditolak dengan `401`; sesi lokal dibersihkan oleh frontend. |
| Isolasi dua pengguna | User A tidak dapat membaca/mengubah cart, order, atau review milik User B dengan mengubah `user_id`. |
| Gateway dan direct service | Request yang tidak terautentikasi ditolak baik melalui Gateway maupun jalur service yang masih dapat dijangkau. |

## 7. Runtime dan dependency

**Runtime Auth Service yang disetujui:** Node.js + Express. Scaffold package
Auth Service telah dibuat; server dan endpoint belum dibuat. Dependency
dideklarasikan di package Auth Service, terpisah dari Gateway.

| Dependency | Status dan kegunaan |
|---|---|
| `express` | Dipasang di Auth Service; mengikuti pola Gateway/Product. |
| `pg` | Dipasang di Auth Service; driver PostgreSQL. |
| `node-pg-migrate` | Dipasang di Auth Service; menjalankan migration versioned. |
| `argon2` | Dipasang; native binding berhasil dimuat untuk Argon2id. |
| `jsonwebtoken` | Dipasang; untuk sign/verify RS256. |
| `dotenv` | Dipasang; membaca `.env` lokal yang diabaikan Git. |
| `cookie-parser` | Dipasang untuk membaca refresh cookie pada tahap endpoint nanti. |
| `express-rate-limit` | Dipasang untuk login/provisioning pada tahap endpoint nanti. |
| `helmet` | Dipasang untuk header keamanan HTTP. |
| `zod` | Dipasang untuk validasi request. |
| `supertest` (dev) | Dipasang untuk endpoint tests setelah Express routes dibuat. |

`crypto` Node bawaan cukup untuk membuat refresh token acak dan hash SHA-256;
tidak perlu dependency token generator tambahan. `npm install` berhasil dan
melaporkan 0 vulnerability. Jika email verification
disetujui, email provider/client dan konfigurasi delivery menjadi dependency
tambahan; belum ada konfigurasi tersebut yang ditetapkan untuk Auth Service.

## 8. Integrasi Gateway

- Tambahkan `AUTH_SERVICE_URL` pada Gateway dan proxy `/auth/*` ke upstream
  Auth Service tanpa mengubah proxy domain yang sudah ada.
- Pertahankan endpoint auth sebagai route Gateway; jangan meletakkan akses
  langsung ke database user di Gateway.
- Gateway memverifikasi access JWT untuk route yang dilindungi. Cart, Order,
  dan Review juga harus memverifikasi JWT atau menerima identitas dari jalur
  internal yang terautentikasi; request client tidak boleh dapat memalsukan
  header identitas.
- Untuk cookie refresh, Gateway meneruskan `Set-Cookie`/`Cookie`, CORS memakai
  allowlist origin dan credentials, frontend mengirim credentials, serta
  endpoint refresh/logout menerapkan pemeriksaan Origin/CSRF.
- Port service yang kini dipublikasikan langsung perlu dibatasi. Uji jalur
  publik hanya melalui Gateway dan pastikan port internal tidak dapat
  melewati autentikasi.
- Product CRUD saat ini juga tidak memakai auth middleware. Apakah mutasi
  Product harus dilindungi adalah **keputusan scope yang perlu persetujuan**;
  jangan menambahkannya diam-diam pada tahap ini.

## 9. File tahap 6C.1 dan file implementasi mendatang

File persiapan yang sudah dibuat:

- `auth-service/package.json` dan `auth-service/package-lock.json`.
- `auth-service/.env.example` tanpa database URL, credential, atau key asli.
- `auth-service/src/config/database.js`, fail-closed bila
  `AUTH_DATABASE_URL` belum diisi, hanya menerima URL PostgreSQL, dan menolak
  database selain `auth_db`.
- `auth-service/scripts/migrate.js` dan migration awal users/refresh_sessions.
- `auth-service/tests/database-config.test.js`, unit tests konfigurasi.

Validasi lokal: `npm test` lulus (3/3), syntax check file konfigurasi dan
migration lulus, dan `npm audit --omit=dev` melaporkan 0 vulnerability.
Runner dan export `up`/`down` migration berhasil dimuat. Percobaan migration
berhenti sebelum koneksi karena `AUTH_DATABASE_URL` belum disediakan.
The Auth Service now includes Express endpoints, migrations, a Dockerfile,
healthcheck, and Compose integration. The live auth database is created and
migrated only in its own persistent volume at startup.

### Auth Service dan infrastruktur yang masih akan dibuat

- Entry point/app Express, route/controller/service auth, middleware validasi
  JWT, dan konfigurasi validasi request.
- Server provisioning berizin dan endpoint yang telah disetujui.
- Dockerfile dan konfigurasi Compose Auth setelah database/credential aktual
  disediakan; jangan menambah database container duplikat.
- Integration tests untuk database dan endpoint.

### Gateway

- Ubah `gateway/index.js` untuk proxy `/auth/*`, konfigurasi CORS yang eksplisit,
  dan validasi JWT pada route yang memerlukan identitas.
- Tambahkan dependency Gateway hanya jika implementasi validasi/proxy
  membutuhkannya; `jsonwebtoken` sudah tercantum, tetapi belum digunakan.
- Tambahkan test route/proxy/error untuk Gateway; `gateway/package.json` saat
  ini belum memiliki test suite nyata.

### Service domain - hanya perubahan yang diperlukan untuk identitas dan ownership

- Cart: middleware token, ambil user UUID dari klaim terverifikasi, hapus
  kepercayaan pada `userId`/`user_id` dari client, dan migrasi kolom `user_id`
  jika UUID disetujui. Kandidat file: `routes/api.php`,
  `app/Http/Controllers/CartController.php`, `app/Services/CartService.php`,
  migrasi `cart_items`.
- Order: middleware token, derive owner dari `sub`, dan perbarui validasi,
  controller, serta kolom `user_id` bila format UUID disetujui. Order user
  scaffold tetap bukan sumber identitas. Kandidat file: `routes/api.php`,
  `app/Http/Controllers/Api/V1/OrderController.php`,
  `app/Http/Requests/StoreOrderRequest.php`, migrasi orders.
- Review: verifikasi token, derive `user_id` dari `sub`, ubah schema validation
  yang sekarang meminta integer, dan pastikan update/delete hanya untuk pemilik.
  Kandidat file: `app/routes/review_routes.py`,
  `app/schemas/review_schema.py`, controller/service/model.
- Migrasi ID historis Cart/Order/Review memerlukan pemetaan akun nyata; jika
  pemetaan tidak tersedia, rencana transisi/backfill harus disetujui sebelum
  perubahan schema.

### Frontend

- Pertahankan shape context publik di `src/auth/AuthContext.js` dan nilai
  `{user, ready, notice, login, logout}` di `src/auth/AuthProvider.jsx`.
- Ubah `src/api/authApi.js` untuk register/login/me/refresh/logout dan
  `src/api/http.js` untuk cookie credentials dan refresh single-flight.
- Ganti `src/auth/tokenStore.js` dari `localStorage` ke penyimpanan access token
  in-memory; refresh token tidak boleh dapat dibaca JavaScript.
- Tambahkan tes alur auth frontend. Halaman/form register belum ada dan hanya
  ditambahkan jika disetujui sebagai scope UI.

## 10. Urutan implementasi dan persetujuan

### Sudah final berdasarkan persetujuan

1. Auth Service khusus adalah pemilik identitas dan sumber user otoritatif.
2. Email adalah identifier login.
3. Access token adalah JWT dengan masa berlaku 15 menit.
4. Refresh token berotasi dan dapat dicabut.
5. Gateway adalah pintu masuk API publik.
6. PostgreSQL 16 menjadi engine database Auth yang terpisah.
7. Node.js + Express menjadi runtime Auth Service.
8. `user_id` memakai UUID.
9. Argon2id untuk password hashing dan RS256 untuk JWT.

### Rekomendasi teknis; perlu persetujuan sebelum implementasi

1. Lokasi/cluster PostgreSQL Auth, database logis `auth_db`, role terisolasi,
   dan credential aktual. Jangan berbagi schema atau credential `cartdb`.
2. Registration saat ini dirancang sebagai provisioning berizin, bukan
   pendaftaran anonim. Tentukan caller provisioning dan apakah public signup
   serta verifikasi email dibutuhkan.
3. Parameter Argon2id setelah benchmark; lokasi/key injection RS256, issuer/
   audience, rotasi key, dan masa berlaku refresh token.
4. Cookie/CORS policy, rate limit, dan apakah logout harus mencabut access JWT
   seketika.
5. Kontrak field profil publik dan migrasi `user_id` integer yang sudah
   tersimpan di service domain.
6. Apakah mutasi Product juga memerlukan autentikasi.

### Urutan kerja setelah persetujuan

1. Sediakan dan konfirmasi database PostgreSQL Auth, role, credential, key
   injection, serta kebijakan registration/provisioning.
2. Uji konektivitas ke `auth_db`, lalu terapkan dan verifikasi migration;
   jangan jalankan migration terhadap Cart atau Order.
3. Implementasikan Auth Service, Argon2id, login, register,
   me, refresh rotation/reuse detection, logout/revocation, rate limits, dan
   test endpoint.
4. Integrasikan proxy dan JWT validation di Gateway tanpa merusak route lama.
5. Terapkan validasi token dan ownership di Cart, Order, dan Review; putuskan
   serta uji backfill ID historis.
6. Batasi port langsung, CORS, dan cookie credentials.
7. Migrasikan frontend ke access token in-memory, refresh cookie, dan logout
   server-side sambil mempertahankan API context.
8. Jalankan test matrix di atas, backend tests relevan, `npm run lint`,
   `npm run build`, dan end-to-end checks untuk login, refresh, logout, serta
   isolasi pengguna.
