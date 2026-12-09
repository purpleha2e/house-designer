import { S3 } from '@aws-sdk/client-s3'
import type { WorkspaceObjects } from './workspace-store.ts'

export function workspaceSpacesFromEnvironment(env: NodeJS.ProcessEnv): WorkspaceObjects | undefined {
  const { WORKSPACE_SPACES_BUCKET: bucket, WORKSPACE_SPACES_REGION: region,
    WORKSPACE_SPACES_KEY: accessKeyId, WORKSPACE_SPACES_SECRET: secretAccessKey } = env
  if (!bucket && !region && !accessKeyId && !secretAccessKey) return
  if (!bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) || bucket === 'habreno-catalogue-prod' ||
      !region || !/^[a-z]+\d+$/.test(region) || !accessKeyId || !secretAccessKey) {
    throw new Error('Configure the private workspace Spaces bucket, region, key and secret together.')
  }

  const s3 = new S3({
    endpoint: `https://${region}.digitaloceanspaces.com`,
    region: 'us-east-1',
    credentials: { accessKeyId, secretAccessKey },
    // Spaces does not implement all of the optional AWS checksum headers.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  const objectKey = (workspaceId: string, assetId: string) => {
    if (![workspaceId, assetId].every(id => /^[a-f0-9-]{36}$/.test(id))) throw new Error('Invalid internal object key')
    return `workspaces/${workspaceId}/${assetId}`
  }
  const request = () => ({ abortSignal: AbortSignal.timeout(120_000) })
  return {
    async put(workspaceId, assetId, contents) {
      await s3.putObject({
        Bucket: bucket, Key: objectKey(workspaceId, assetId), Body: contents, ACL: 'private',
        ContentType: 'application/octet-stream',
      }, request())
    },
    async get(workspaceId, assetId) {
      const { Body } = await s3.getObject({ Bucket: bucket, Key: objectKey(workspaceId, assetId) }, request())
      if (!Body) throw new Error('The workspace object was empty.')
      return Body.transformToByteArray()
    },
    async delete(workspaceId, assetId) {
      await s3.deleteObject({ Bucket: bucket, Key: objectKey(workspaceId, assetId) }, request())
    },
  }
}
