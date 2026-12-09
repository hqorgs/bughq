import { Action } from '@stacksjs/actions/runtime'
import { currentUser } from '../../Support/access'
import { apiTokensOf, json, tokenView } from './shared'

export default new Action({
  name: 'ListAccountTokensAction',
  description: 'List the signed-in user\'s live API tokens',
  method: 'GET',
  apiResponse: false,

  async handle(request) {
    const user = await currentUser(request)
    if (!user)
      return json({ error: 'unauthorized' }, 401)
    return json({ tokens: (await apiTokensOf(Number(user.id))).map(tokenView) })
  },
})
