import { Action } from '@stacksjs/actions/runtime'
import { avatarFor, deleteAvatar } from '../../Support/avatars'
import { currentUser } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

/**
 * Remove the signed-in user's uploaded photo. Answers with what the app should
 * draw now: a social-login photo if there is one, else '' for initials.
 */
export default new Action({
  name: 'DeleteAvatarAction',
  description: 'Remove the signed-in user\'s profile photo',
  method: 'DELETE',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)
    await deleteAvatar(Number(user.id))
    const next = await avatarFor(Number(user.id))
    return json({ avatar: next.url })
  },
})
