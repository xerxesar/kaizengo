# Storage app

`apps/storage` is KaizenGo's central S3-compatible object storage app (`autoInstall: true`, `spa: false`). It provides `storage.files` to other apps and stores objects in [SeaweedFS](https://github.com/seaweedfs/seaweedfs) (or any S3-compatible endpoint). Apps use the platform service contract instead of holding S3 credentials or talking to the bucket directly.

## What it owns

- **S3 backend** — SigV4 client in `internal/platform/storage/s3` (path-style requests, bucket bootstrap, put/get/head/delete, presigned GET).
- **File metadata** — `storage.file` rows in the `storage` Postgres schema, scoped by organization, app namespace and optional owner app record.
- **Platform contract** — `internal/platform/storage` (`storage.Service`, `FromHost`, `PutOptions`, `OwnerRef`, `File`).
- **HTTP API** — session/ACL upload, download and delete routes, plus public reads for `visibility: public` files.
- **GraphQL** — `storageConfig`, `storagePresignFile`, `storageUpdateFile`, `storageDeleteFile`, and the `storageFiles` / `storageFile` catalog records.
- **UI** — Apps → Storage with **Gallery** (kanban cards grouped by app with image previews), **All files** (searchable table), **Upload file**, and the file detail/edit form.

## UI screens

| Menu | Screen | Purpose |
|---|---|---|
| Files → Gallery | `FileGallery` | Kanban/gallery grouped by `app`; cards show the image/file preview, name and app |
| Files → All files | `FileList` | Searchable, paginated table with thumbnail preview, metadata and delete action |
| Files → Upload file | `UploadFile` | Pick a file, choose app namespace/visibility and optional JSON metadata |
| (dialog/form) | `FileForm` | File detail form: preview, rename, visibility change, metadata/owner fields and delete |

## Running SeaweedFS

`docker-compose.yml` includes a `seaweedfs` service on S3 port `8333` with the matching dev credentials and bucket. Start it with:

```bash
make storage-up    # docker compose up -d seaweedfs
make storage-down
```

Configure the app through the `KaizenGo_S3_*` environment variables — see [Environment reference](../reference/environment.md#storage). `.env.example` has working local values. When `KaizenGo_S3_ENDPOINT` (or the credentials) is unset, the app still loads and serves metadata, but uploads/downloads return `503` and `storageConfig { configured }` is `false`. The bucket is created on first use if it is missing.

## Data model

`storage.file` is `internal: true` and disables company/project/site placement context (files belong to the organization):

| Field | Purpose |
|---|---|
| `key` | Object key inside the bucket (`orgs/<org>/<app>/<uuid>-<name>` by default, plus optional `KaizenGo_S3_PREFIX`) |
| `bucket` | Bucket the object was written to |
| `app` | Owner namespace supplied by the calling app |
| `name` | Sanitized original filename |
| `mimeType` | Content type stored with the object |
| `size` | Object size in bytes |
| `etag` | Object ETag returned by S3 |
| `visibility` | `private` (default) or `public` |
| `metadata` | Optional JSON object supplied by the caller |
| `ownerApp` / `ownerModel` / `ownerRecordId` | Optional owning record (`mines.sample`, `website.site`, `forms.form_asset`, …) used for record-scoped ACL checks |
| `url` | Computed on read: `/api/storage/files/<id>` |
| `publicUrl` | Computed on read for public files: `/api/storage/public/<id>` |

Internal models have no generic create/update/delete mutations; writes go through the storage service or HTTP upload route.

## HTTP API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/api/storage/files` | session + `storage.file` create | Upload a file (multipart field `file`, or raw body) |
| `GET` / `HEAD` | `/api/storage/files/{id}` | session + `storage.file` read | Stream a private file (`?download=1` sets attachment disposition) |
| `DELETE` | `/api/storage/files/{id}` | session + `storage.file` delete | Remove the object and metadata row |
| `GET` / `HEAD` | `/api/storage/public/{id}` | public | Stream a file whose `visibility` is `public` |

Multipart upload accepts optional fields `app`, `visibility`, `name`, `metadata` (JSON object), and owner fields `ownerApp`, `ownerModel`, `ownerRecordId` (ownerApp defaults to `app`). Raw uploads accept the same values through query parameters or headers (`X-File-Name`, `X-Storage-App`, `X-Storage-Visibility`, `X-Storage-Owner-App`, `X-Storage-Owner-Model`, `X-Storage-Owner-Record-Id`). Owner references are validated against the owning record's ACL at upload time. The request body is limited by `KaizenGo_S3_MAX_UPLOAD_MB` (default 100 MiB).

```bash
# Upload a file for an app (session cookie from /auth/login).
curl -b cookies.txt -F file=@report.pdf -F app=myapp -F visibility=private \
  http://localhost:8080/api/storage/files

# Download it back (or send the returned /api/storage/files/<id> URL).
curl -b cookies.txt -o report.pdf http://localhost:8080/api/storage/files/<id>
```

## GraphQL

```graphql
query {
  storageConfig { configured healthy endpoint bucket region maxUploadMb }
  storageFiles { id name app mimeType size visibility url publicUrl ownerModel ownerRecordId createdAt }
  storageFile(id: "…") { id url publicUrl etag metadata ownerApp ownerModel ownerRecordId }
  storagePresignFile(id: "…", expiresSeconds: 300) { url expiresAt }
}

mutation {
  storageUpdateFile(id: "…", name: "renamed.pdf", visibility: "public") { id name visibility url }
  storageDeleteFile(id: "…")
}
```

- `storageConfig` reports safe backend settings (never secrets) and whether the bucket is reachable.
- `storageFiles` lists files for the organization (supports search/filter/group/pagination); `storageFile` loads one and enforces its owner record ACL.
- `storageUpdateFile` updates the editable `name`/`visibility` fields.
- `storagePresignFile` returns a time-limited presigned S3 GET URL (maximum 24 hours) after enforcing the file and owner ACL.
- `storageDeleteFile` removes both the object and its metadata row after enforcing ACLs.

## Using storage from another app

Declare the dependency and capability in `app.yaml`:

```yaml
depends:
  - storage
uses:
  - storage.files
```

Then obtain the service from the host bag instead of importing `apps/storage`:

```go
import (
	"io"

	"kaizengo/internal/host/module"
	pstorage "kaizengo/internal/platform/storage"
)

func saveAttachment(ctx context.Context, host *module.Host, orgID, userID string, r io.Reader) (*pstorage.File, error) {
	svc, err := pstorage.FromHost(host)
	if err != nil {
		return nil, err
	}
	return svc.Put(ctx, pstorage.PutOptions{
		OrgID:       orgID,
		AuthorID:    userID,
		App:         "myapp",
		Name:        "attachment.pdf",
		ContentType: "application/pdf",
		Visibility:  pstorage.VisibilityPrivate,
		Owner: &pstorage.OwnerRef{
			App:      "myapp",
			Model:    "record",
			RecordID: "…",
		},
	}, r)
}
```

Read it back with `svc.Open(ctx, orgID, file.ID)` (or `Stat`, `Delete`, `List`, `PresignGet`). The service is trusted in-process: callers enforce their own record/domain ACL, and the stored `orgId`/`app` scope keeps files separated. Public consumers use `svc.OpenPublic(ctx, id)` or the public HTTP route. Set `Owner` when an app record owns the file if the browser will request `/api/storage/files/{id}` directly — the central routes then enforce the owner record ACL in addition to `storage.file`.

| Service method | Purpose |
|---|---|
| `Put(ctx, PutOptions, io.Reader) (*File, error)` | Upload to S3 and create the metadata row (optional `Owner` ref) |
| `Stat(ctx, orgID, id) (*File, error)` | Load org-scoped metadata |
| `Open(ctx, orgID, id) (*File, io.ReadCloser, error)` | Open org-scoped metadata and object content |
| `OpenPublic(ctx, id) (*File, io.ReadCloser, error)` | Open content only when visibility is `public` |
| `Delete(ctx, orgID, id) error` | Delete object and metadata |
| `List(ctx, orgID, app) ([]File, error)` | List metadata for an org (optionally filtered by app) |
| `PresignGet(ctx, orgID, id, ttl) (string, time.Time, error)` | Presigned direct download URL |
| `Healthy(ctx) error` | Check backend reachability (bootstraps the bucket if needed) |

From browser code, use the GraphQL fields and the `/api/storage/*` routes with the session cookie — not the Go service.

## Permissions and security

- `apps/storage/security.yaml` grants the `member` role the storage queries/commands and `read`/`create`/`update`/`delete` on `storage.file`; admins hold the wildcard grant.
- The HTTP upload/download/delete routes check `storage.file` ACL actions and organization ownership.
- **Owned files enforce two ACLs:** `storage.file` plus the owning record's model resource. For a file with `ownerApp: mines`, `ownerModel: sample`, `ownerRecordId: <id>`, opening `/api/storage/files/{fileId}` requires permission to read `mines.sample` on that record; changing/deleting it requires update access on that record. This is how a mining record image stays readable only to users authorized to read that record.
- Apps that embed the file URL in a record should set `ownerApp`/`ownerModel`/`ownerRecordId` (and/or pass `Owner` to the Go service). Apps that serve content through their own token-scoped route (for example public Forms links) can use the trusted Go service directly and apply their own token/record checks.
- Object keys are prefixed with the org id; callers cannot choose arbitrary keys, so path traversal and cross-org overwrites are avoided.
- Credentials stay in server environment variables. `storageConfig` exposes only endpoint/bucket/region and the upload limit.
- `public` visibility is an explicit opt-in; private files require both session and ACL and are never served by the public route.

## Consumers

- **Forms** — `form_asset` uploads go to `storage.files` (`app: forms`, owner `forms.form_asset`); legacy base64 rows remain readable.
- **Maps** — imported image overlays are uploaded to `storage.files` (`app: maps`, owner `maps.attachment`) and removed when the attachment is deleted.
- **Website** — site logo/favicon and content-entry cover image pickers upload public files (`app: website`) and store `/api/storage/public/<id>` URLs.

## Related

- [Capabilities](../guides/capabilities.md) — `storage.files` contract
- [Environment reference](../reference/environment.md#storage) — `KaizenGo_S3_*` variables
- [Go SDK](../guides/go-sdk.md) — app architecture
- [Apps catalog](index.md)
