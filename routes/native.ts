import { route } from '@stacksjs/router'

/**
 * Native app support: symbol uploads, upload tokens, and release health.
 */
route.post('/api/debug-files', 'Actions/Native/UploadDebugFileAction').skipCsrf()
route.get('/api/projects/{projectId}/debug-files', 'Actions/Native/ListDebugFilesAction')
route.delete('/api/projects/{projectId}/debug-files/{fileId}', 'Actions/Native/DeleteDebugFileAction').skipCsrf()
route.get('/api/projects/{projectId}/upload-tokens', 'Actions/Native/ListUploadTokensAction')
route.post('/api/projects/{projectId}/upload-tokens', 'Actions/Native/CreateUploadTokenAction').skipCsrf()
route.delete('/api/projects/{projectId}/upload-tokens/{tokenId}', 'Actions/Native/DeleteUploadTokenAction').skipCsrf()
route.get('/api/projects/{projectId}/releases', 'Actions/Native/ListReleasesAction')
