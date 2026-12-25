import { Action } from '@stacksjs/actions/runtime'
import { response } from '@stacksjs/router'
import * as crypto from 'node:crypto'
import process from 'node:process'
import { hasBearerHeader, infraReleasesDb, requestInput } from '../../Hq/infra-releases'

export default new Action({
  name: 'CheckRegressionAction',
  description: 'Compare a release crash rate with its threshold and return a signed regression payload',
  method: 'POST',
  apiResponse: false,

  async handle(request: any) {
    if (!hasBearerHeader(request))
      return response.json({ ok: false, error: 'Bearer BUGHQ_KEY required' }, 401)
    const sha = String(request?.param?.('sha') || request?.params?.sha || '')
    const body = requestInput(request)
    const errorRatePct = Number(body.errorRatePct ?? 0)
    const thresholdPct = Number(body.thresholdPct ?? 5)
    const release = infraReleasesDb().query('SELECT * FROM infrahq_releases WHERE release_sha = ? ORDER BY recorded_at DESC LIMIT 1').get(sha) as any
    const regressionDetected = errorRatePct >= thresholdPct
    const webhookPayload = JSON.stringify({
      event: 'deploy.regression',
      teamId: String(body.teamId || 'team-default'),
      deploymentId: release?.deployment_id || String(body.deploymentId || ''),
      releaseSha: sha,
      errorRatePct,
      summary: String(body.summary || `Crash rate ${errorRatePct}% exceeded ${thresholdPct}% threshold`),
    })
    const ts = Math.floor(Date.now() / 1000)
    const secret = process.env.INFRAHQ_HQ_WEBHOOK_SECRET || process.env.APP_KEY || 'bughq-regression-dev-secret'
    const signature = `t=${ts},v1=${crypto.createHmac('sha256', secret).update(`${ts}.${webhookPayload}`).digest('hex')}`
    return response.json({
      ok: true,
      regressionDetected,
      targetWebhook: `${(process.env.INFRAHQ_URL || 'https://infrahq.org').replace(/\/+$/, '')}/api/webhooks/hq`,
      signatureHeader: signature,
      payload: JSON.parse(webhookPayload),
    })
  },
})
