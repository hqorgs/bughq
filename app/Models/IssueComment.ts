import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'IssueComment',
  table: 'issue_comments',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_issue_comments_issue', columns: ['issue_id', 'created_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    issue_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    author_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    author_email: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    body: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
