import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'EventAttachment',
  table: 'event_attachments',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_event_attachments_event', columns: ['event_id'] },
    { name: 'idx_event_attachments_issue', columns: ['issue_id'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    issue_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    event_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    filename: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    content_type: { required: true, fillable: true, default: 'application/octet-stream', validation: { rule: schema.string().max(128) } },
    byte_size: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    storage_key: { required: true, fillable: true, validation: { rule: schema.string() } },
    sha256: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
  },
})
