import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'UserFeedback',
  table: 'user_feedback',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_user_feedback_project', columns: ['project_id', 'created_at'] },
    { name: 'idx_user_feedback_issue', columns: ['issue_id'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    issue_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    event_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    name: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(160).optional() } },
    email: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(255).optional() } },
    message: { required: true, fillable: true, validation: { rule: schema.string() } },
    url: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    screenshot_key: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
  },
})
