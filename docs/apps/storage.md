# Storage app

`apps/storage` is KaizenGo's central S3-compatible object storage app (`autoInstall: true`). It provides `storage.files` to other apps and stores objects in [SeaweedFS](https://github.com/seaweedfs/seaweedfs) (or any S3-compatible endpoint). Apps use the platform service contract instead of holding S3 credentials or talking to buckets directly.

## What it owns

- **S3 backend** — SigV4 client in `internal/platform/storage/s3` (path-style requests, bucket bootstrap, put/get/head/delete, presigned GET).
- **Buckets and folders** — `storage.bucket` records for S3 buckets (the configured default bucket is exposed automatically) and `storage.folder` records for logical folder prefixes inside a bucket.
- **File metadata** — `storage.file` rows in the `storage` Postgres schema, scoped by organization, bucket, folder, app namespace and optional owner app record.
- **Platform contract** — `internal/platform/storage` (`storage.Service`, `FromHost`, `PutOptions`, `OwnerRef`, `File`, `BucketBackend`).
- **HTTP API** — session/ACL upload, download and delete routes, plus public reads for `visibility: public` files.
- **GraphQL** — `storageConfig`, `storageSettings` / `updateStorageSettings`, `storagePresignFile`, `storageUpdateFile`, `storageDeleteFile`, and the `storageFiles` / `storageFile` catalog records.
- **UI** — Apps → Storage with **Gallery** (kanban cards grouped by app with image previews), **All files** (searchable table), **Upload file**, and the file detail/edit form. It also owns the **Storage** settings page and injects it into the Settings app via `exports.menus` (`settings` → `Storage`).

## UI screens

| Menu | Screen | Purpose |
|---|---|---|
| Files → Gallery | `FileGallery` | Kanban/gallery grouped by `app`; cards show the image/file preview, name and app |
| Files → All files | `FileListPage` | Searchable, paginated table with thumbnail preview, metadata and delete action; a bucket/folder tree sidebar filters the list by selected bucket or folder prefix |
| Files → Upload file | `UploadFile` | Pick a file, choose bucket/folder, app namespace, visibility and optional JSON metadata |
| Buckets | `BucketList` / `BucketForm` | List/create/edit buckets (default bucket cannot be deleted; custom bucket creates/deletes the S3 bucket) |
| Folders | `FolderTree` | Hierarchical tree of buckets and virtual folder prefixes; create root folders or subfolders under a selected parent, edit metadata and delete empty folders |
| Settings → Storage | `StorageSettings` | Configure the S3 endpoint, region, default bucket, key prefix, upload limit and credentials (secrets masked); **Test connection** checks the draft config against S3 without saving, and **Save** reloads the backend live |
| (dialog/form) | `FileForm` | File detail form: preview, rename, visibility change, metadata/owner fields and delete |

### App namespace

The `app` field (shown as **App namespace** in Upload) is a logical ownership/grouping label supplied by the caller — `forms`, `maps`, `website`, `storage`, etc. It is stored on `storage.file.app`, used by the Gallery kanban grouping and displayed in lists, and used in the default object key prefix (`orgs/<org>/<app>/…`). It is **not** an ACL namespace: access is controlled by `storage.file` ACL plus the optional owner record ACL. Buckets and folders are separate container fields; when a folder is selected its path replaces the `<app>` segment in the key (`orgs/<org>/<folder path>/…`).

## Running SeaweedFS

`docker-compose.yml` includes a `seaweedfs` service on S3 port `8333` with the matching dev credentials and bucket. Start it with:

```bash
make storage-up    # docker compose up -d seaweedfs
make storage-down
```

Configure the app in **Settings → Storage** or through the `KaizenGo_S3_*` environment variables — see [Environment reference](../reference/environment.md#storage). `.env.example` has working local values. Values saved from Settings → Storage are persisted server-side in `.kaizengo/storage.json` (mode `0600`, override path `KaizenGo_S3_CONFIG`) and override the environment; environment variables act as the fallback. Saving reloads the running storage backend immediately. When `KaizenGo_S3_ENDPOINT` (or the credentials) is unset and nothing is stored, the app still loads and serves metadata, but uploads/downloads return `503` and `storageConfig { configured }` is `false`. The bucket is created on first use if it is missing.

## Data model

`storage.file` is `internal: true` and disables company/project/site placement context (files belong to the organization):

| Model | Fields |
|---|---|
| `storage.bucket` | `name` (S3 bucket name, immutable), `displayName`, `description`, `isDefault` (configured default bucket record, protected from deletion) |
| `storage.folder` | `bucketId` / `bucketName`, `name`, immutable hierarchical `path` (prefix inside bucket, segments separated by `/`), `description`; unique per bucket path |
| `storage.file` | See below |

| Field | Purpose |
|---|---|
| `key` | Object key inside the bucket (`orgs/<org>/<app>/<uuid>-<name>` by default, or `orgs/<org>/<folder path>/<uuid>-<name>`; plus optional `KaizenGo_S3_PREFIX`) |
| `bucket` | Bucket the object was written to |
| `folderId` / `folderPath` | Optional owning folder and its prefix path |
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

Multipart upload accepts optional fields `app`, `bucket`, `folderId`, `visibility`, `name`, `metadata` (JSON object), and owner fields `ownerApp`, `ownerModel`, `ownerRecordId` (ownerApp defaults to `app`). Raw uploads accept the same values through query parameters or headers (`X-File-Name`, `X-Storage-App`, `X-Storage-Bucket`, `X-Storage-Folder-Id`, `X-Storage-Visibility`, `X-Storage-Owner-App`, `X-Storage-Owner-Model`, `X-Storage-Owner-Record-Id`). Owner references are validated against the owning record's ACL at upload time; bucket/folder references are validated against the organization's catalog. The request body is limited by `KaizenGo_S3_MAX_UPLOAD_MB` (default 100 MiB).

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
  storageSettings {
    endpoint region bucket keyPrefix maxUploadMb
    hasAccessKey accessKeyHint hasSecretKey secretKeyHint configured missingReason
  }
  storageBuckets { id name displayName description isDefault }
  storageFolders { id bucketId bucketName name path description }
  storageFiles { id name app bucket folderPath mimeType size visibility url publicUrl ownerModel ownerRecordId createdAt }
  storageFile(id: "…") { id url publicUrl etag metadata ownerApp ownerModel ownerRecordId }
  storagePresignFile(id: "…", expiresSeconds: 300) { url expiresAt }
}

mutation {
  testStorageSettings(
    endpoint: "http://localhost:8333", region: "us-east-1", bucket: "kaizengo",
    maxUploadMb: 100, accessKey: "…", secretKey: "…"
  ) { ok bucketExists error }
  updateStorageSettings(
    endpoint: "http://localhost:8333", region: "us-east-1", bucket: "kaizengo",
    maxUploadMb: 100, accessKey: "…", secretKey: "…"
  ) { configured bucket maxUploadMb hasAccessKey hasSecretKey missingReason }
  storageCreateBucket(name: "media", displayName: "Media", description: "Shared media") { id name }
  storageCreateFolder(bucketId: "…", name: "2026", path: "reports/2026", description: "Annual reports") { id path }
  storageUpdateFile(id: "…", name: "renamed.pdf", visibility: "public") { id name visibility url }
  storageDeleteFile(id: "…")
  storageDeleteFolder(id: "…")
  storageDeleteBucket(id: "…")
}
```

- `storageConfig` reports safe backend settings (never secrets) and whether the default bucket is reachable.
- `storageSettings` returns the persisted/effective settings with secrets masked to presence flags and last-4 hints; `updateStorageSettings` validates, persists and reloads the backend. Pass `accessKey`/`secretKey` to replace a stored secret, or `clearAccessKey`/`clearSecretKey` to unset it (an explicit clear overrides the env fallback).
- `testStorageSettings` takes the same draft fields as `updateStorageSettings` and checks S3 reachability without persisting or creating the bucket (`ok: true, bucketExists: false` means the endpoint/credentials work and the bucket will be created on first upload).
- `storageBuckets` / `storageFolders` manage S3 buckets and virtual folder prefixes; `storageFolders` paths and bucket names are immutable after creation. The folder UI builds its tree from `/`-separated prefix paths (missing intermediate prefixes appear as virtual nodes), and `createFolder` accepts an optional `path` to create a nested prefix under an existing parent. The configured default bucket is created lazily in the catalog and cannot be deleted.
- `storageFiles` lists files for the organization (supports search/filter/group/pagination) and hides owned files whose owner record the caller cannot read; `storageFilesCount` and `storageFilesGroups` use the same filtered set. `storageFile` loads one and enforces its owner record ACL.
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

Read it back with `svc.Open(ctx, orgID, file.ID)` (or `Stat`, `Delete`, `List`, `PresignGet`). The service is trusted in-process: callers enforce their own record/domain ACL, and the stored `orgId`/`app` scope keeps files separated. Public consumers use `svc.OpenPublic(ctx, id)` or the public HTTP route. Set `Owner` when an app record owns the file if the browser will request `/api/storage/files/{id}` directly — the central routes then enforce the owner record ACL in addition to `storage.file`. Optional `Bucket` and `FolderID` fields in `PutOptions` target a managed bucket/folder (default bucket otherwise).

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

- `apps/storage/security.yaml` grants the `member` role the storage queries/commands and `read`/`create`/`update`/`delete` on `storage.file`, `storage.bucket` and `storage.folder`; admins hold the wildcard grant.
- The HTTP upload/download/delete routes check `storage.file` ACL actions and organization ownership.
- Buckets/folders are org-scoped models. Custom bucket creation validates the S3 bucket name, checks cross-organization name uniqueness, creates the S3 bucket, then the catalog row; bucket deletion requires an empty bucket (no file/folder rows) and refuses the configured default bucket. Folder deletion refuses folders that contain files or subfolders; folder paths and bucket names are immutable.
- **Owned files enforce two ACLs:** `storage.file` plus the owning record's model resource. For a file with `ownerApp: mines`, `ownerModel: sample`, `ownerRecordId: <id>`, opening `/api/storage/files/{fileId}` requires permission to read `mines.sample` on that record; changing/deleting it requires update access on that record. This is how a mining record image stays readable only to users authorized to read that record.
- **List/count/group filtering:** GraphQL list queries (`storageFiles`, `storageFilesCount`, `storageFilesGroups`), and therefore the Storage Gallery/All files screens, drop owned files whose owner record the caller cannot read. Trusted in-process `storage.Service` calls skip this UI filter.
- Apps that embed the file URL in a record should set `ownerApp`/`ownerModel`/`ownerRecordId` (and/or pass `Owner` to the Go service). Apps that serve content through their own token-scoped route (for example public Forms links) can use the trusted Go service directly and apply their own token/record checks.
- Object keys are prefixed with the org id; callers cannot choose arbitrary keys, so path traversal and cross-org overwrites are avoided.
- Credentials stay on the server in environment variables or `.kaizengo/storage.json` (mode `0600`). `storageConfig` exposes only endpoint/bucket/region and the upload limit; `storageSettings` exposes only masked credential hints, never secrets.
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
