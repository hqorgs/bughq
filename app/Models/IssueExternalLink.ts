import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'IssueExternalLink',
  table: 'issue_external_links',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_issue_links_issue', columns: ['issue_id'] },
    { name: 'idx_issue_links_external', columns: ['provider', 'external_id'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    issue_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    provider: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    external_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    external_key: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(128).optional() } },
    external_url: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    status: { required: true, fillable: true, default: 'open', validation: { rule: schema.string().max(32) } },
    synced_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
