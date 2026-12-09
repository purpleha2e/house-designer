# Private designs and the Quest viewer

In a workspace-enabled editor, **Save** sends a new design to the signed-in
user's workspace. Saving a reopened workspace design updates the same project
and keeps its viewer URL, including when using **Save to cloud**. If the name of
a new save already exists, choose which design to overwrite or enter another
name. **Save to device** supports local work and
**Download copy** downloads a separate JSON export.

**Project menu → Open...** lists saved workspace designs. **Open from device...**
opens a local JSON file. Choose **Open** to edit a saved design or
**View in 3D / VR** for the read-only viewer. A user can visit their viewer URL in the Quest Browser,
sign in to the same account, and choose the viewer's VR button. The project
remains private and anyone opening the link needs access to the workspace.

The project file carries the personal models and materials used in the design
and any current baked lighting. Published catalogue assets use the catalogue's
media URLs. Personal library entries that have never been used in a saved
design remain in the editor's local library.

## Storage and hosting

In development, `npm run dev:all` uses the loopback workspace service with
SQLite for accounts and project metadata. Its default object storage is local
disk. On the same computer, the built-in catalogue administrator can also use
the catalogue password to sign in to a local workspace. The service verifies
it with the catalogue, and an existing password-based workspace keeps its own
credentials. To test against DigitalOcean Spaces, give the service a dedicated private
bucket and set these server environment variables together:

- `WORKSPACE_SPACES_BUCKET`
- `WORKSPACE_SPACES_REGION`
- `WORKSPACE_SPACES_KEY`
- `WORKSPACE_SPACES_SECRET`

Use a key scoped to the private bucket. Keep the SQLite metadata on durable
storage and back it up with the objects. By default the Spaces configuration
uses a separate `.workspace-spaces-data` directory. An existing workspace
database must stay matched to the object store holding its files.

The public editor build is static. Enable `VITE_HOSTED_WORKSPACE=1` when a
production account service implementing `/api/workspace` is available on the
same HTTPS origin. The loopback development accounts service intentionally
refuses to run in production. The hosted editor and viewer require no direct
access to Spaces or its keys.
