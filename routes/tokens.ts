import { route } from '@stacksjs/router'

/**
 * Account-scoped personal access tokens (`@stacksjs/auth`).
 */
route.get('/api/account/tokens', 'Actions/Tokens/ListAccountTokensAction')
route.post('/api/account/tokens', 'Actions/Tokens/CreateAccountTokenAction').skipCsrf()
route.delete('/api/account/tokens/{tokenId}', 'Actions/Tokens/DeleteAccountTokenAction').skipCsrf()
