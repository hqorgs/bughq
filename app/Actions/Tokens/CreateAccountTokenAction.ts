import { Action } from '@stacksjs/actions/runtime'
import { createToken } from '@stacksjs/auth'
import { currentUser } from '../../Support/access'
import { MAX_API_TOKENS, requestedScopes, tokenExpiry, tokenName } from '../../Support/api-tokens'
import { sameOrigin } from '../../Support/origin'
import { apiTokensOf, json, tokenView } from './shared'

export default new Action({
  name: 'CreateAccountTokenAction',
  description: 'Mint a scoped personal access token for the signed-in user',
  method: 'POST',
  apiResponse: false,

  async handle(request) {
    if (!sameOrigin(request))
      return json({ error: 'forbidden' }, 403)
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)

    const body = (request.jsonBody ?? {}) as Record<string, unknown>
    const name = tokenName(body.name)
    if (!name)
      return json({ error: 'Give the token a name of up to 60 characters.' }, 422)
    const scopes = requestedScopes(body.scopes)
    if (!scopes)
      return json({ error: 'Choose at least one thing the token may do.' }, 422)

    const userId = Number(user.id)
    if ((await apiTokensOf(userId)).length >= MAX_API_TOKENS)
      return json({ error: `An account can hold ${MAX_API_TOKENS} tokens. Revoke one first.` }, 409)

    const created = await createToken(userId, name, scopes, { expiresAt: tokenExpiry(), withRefreshToken: false })
    return json({ token: created.plainTextToken, ...tokenView({ ...created.accessToken, name, scopes }) }, 201)
  },
})
