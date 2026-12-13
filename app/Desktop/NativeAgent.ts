import { createNativeDesktopAgentHandler } from './local-discovery'

export default createNativeDesktopAgentHandler({
  service: 'bughq',
  defaultUrl: 'https://bughq.org',
  defaultName: 'BugHQ',
  urlKeys: ['BUGHQ_URL', 'BUGHQ_HOST'],
  readKeyKeys: ['BUGHQ_READ_KEY'],
  triageTokenKeys: ['BUGHQ_API_TOKEN', 'BUGHQ_TRIAGE_TOKEN'],
  projectKeys: ['BUGHQ_PROJECT_ID', 'BUGHQ_PROJECT'],
  requireProject: true,
})
