# Asset Portal

The separate Node.js account/private-workspace service is described in
[Accounts and workspaces](../docs/accounts-and-workspaces.md). `npm run dev:all`
starts both services and the editor. Its local development accounts are separate
from catalogue administrator accounts.

Floor plan imports use `gpt-6.1-terra` with the workspace OpenAI API key. Set
`HOUSE_DESIGNER_FLOOR_PLAN_MODEL` to use a different vision model for tracing.
`HOUSE_DESIGNER_OPENAI_MODEL` selects the model for Design Assistant requests.

Use **Project menu → Material browser** to organise personal materials and
preview read-only public materials. **Save as my copy** makes a personal material
you can edit. Personal materials are stored in the browser and their images
travel with houses that use them.

After signing in under **Project menu → Catalogue admin sign-in**, open **Material browser**.
Expand a folder under **Catalogue** and choose **New…** to create a material there.
To import a material file, select the destination folder and choose **Import material file**.
The destination appears below **Publish to catalogue**.
You can create, rename or move catalogue folders and delete empty folders here.

Use the pen beside a catalogue material to edit its details, surface settings or
texture maps. **Save changes** keeps its ID and updates the finish in houses that
use it. Drag a material onto a catalogue folder to move it. The bin removes a
material from the catalogue while preserving its finish in existing houses.
Use **Show removed materials** to restore it.

The catalogue service handles administrator publishing and serves public assets.

Run both the React app and upload API:

```powershell
npm run dev:all
```

Or run them separately:

```powershell
npm run dev:portal
npm run dev
```

The server stores uploaded originals and metadata in `manufacturer-assets/`, which is intentionally ignored by git.

Select an item in **Object browser** to see its 3D preview, then choose **Add to
scene**. Use **+ New object** to build a personal object. Administrators can use
the **Catalogue** library in **Object browser** to move and remove listings or upload
new GLB assets. Removal preserves models already placed in houses. Personal objects
and materials can be created and imported without a catalogue account.

Set `ASSET_PORTAL_ADMIN_PASSWORD` on the portal server before exposing it to users.
It sets the initial admin password and replaces an existing default password.
The development account below is available locally. Production mode rejects its
default password.

```text
admin@housedesigner.local / admin
```

## Material Processing

Material image uploads are converted server-side by the local asset portal:

- Keep the original upload.
- Resize only when a source dimension is greater than 2048.
- Convert base color maps to KTX2 ETC1S.
- Convert normal maps to KTX2 UASTC.
- Convert roughness, metalness, and ambient occlusion maps to KTX2 ETC1S.
- Store converted textures in the asset's `processed/` folder.
- Prefer processed KTX2 files in the runtime material catalog, falling back to originals while conversion is queued or if it fails.

Material uploads generate a small catalogue thumbnail from the albedo map or, for a solid finish, the base colour.
The portal fills in missing thumbnails for older published materials in the background when the catalogue is loaded.

The Object browser renders a thumbnail for a GLB or self-contained glTF when no preview image is supplied. With the editor running locally, use
`node scripts/backfill-object-thumbnails.mjs --portal` to render missing thumbnails for bundled models and published uploads.
The script uses the same `ASSET_PORTAL_STORAGE_DIR` as the running asset portal and preserves supplied preview images.
Texture conversion runs in the background and reuses generated KTX2 files.

## Processing Plan

GLB uploads that already contain textures should not be treated as opaque binaries forever. The processing job should:

- Unpack/inspect the GLB with `gltf-transform`.
- Resize and convert embedded textures to KTX2.
- Rebuild an optimized GLB using `KHR_texture_basisu`.
- Preserve the original GLB for future reprocessing.
