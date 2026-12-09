import { Action } from '@stacksjs/actions/runtime'
import { revokeTokenById } from '@stacksjs/auth'
import { currentUser } from '../../Support/access'
import { sameOrigin } from '../../Support/origin'
import { apiTokensOf, json } from './shared'

export default new Action({
  name: 'DeleteAccountTokenAction',
  description: 'Revoke a personal access token owned by the signed-in user',
  method: 'DELETE',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)

    const tokenId = Number(request.params?.tokenId)
    const owned = Number.isSafeInteger(tokenId)
      ? (await apiTokensOf(Number(user.id))).find(token => token.id === tokenId)
      : undefined
    if (!owned)
      return json({ error: 'not found' }, 404)

    await revokeTokenById(owned.id)
    return json({ revoked: true })
  },
})
