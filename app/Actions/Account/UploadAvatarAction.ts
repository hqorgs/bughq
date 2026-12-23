import { Action } from '@stacksjs/actions/runtime'
import { decodeAvatar, saveAvatar } from '../../Support/avatars'
import { currentUser } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

/**
 * Store the signed-in user's profile photo. The body is JSON, `{ image }`, a
 * base64 PNG/JPEG/WebP the account page has already cropped to 256x256.
 *
 * The route skips the framework's CSRF token like every other route here, so
 * two checks stand in for it: the Origin must be this app, and the body must
 * be JSON. A cross-site form can only send urlencoded, multipart or plain
 * text, and a cross-site fetch with a JSON type needs a preflight this app
 * never answers.
 */
export default new Action({
  name: 'UploadAvatarAction',
  description: 'Upload the signed-in user\'s profile photo',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    if (!/^application\/json\b/i.test(request.headers?.get?.('content-type') ?? ''))
      return json({ error: 'Send the image as JSON.' }, 415)
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)
    const decoded = decodeAvatar((request.jsonBody as { image?: unknown } | undefined)?.image)
    if (!decoded.ok)
      return json({ error: decoded.error }, 422)
    const url = await saveAvatar(Number(user.id), decoded.bytes, decoded.mime)
    return json({ avatar: url })
  },
})
