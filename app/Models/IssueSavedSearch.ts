import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'IssueSavedSearch',
  table: 'issue_saved_searches',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_saved_searches_project', columns: ['project_id', 'is_pinned', 'created_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    user_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    name: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    query: { required: true, fillable: true, validation: { rule: schema.string() } },
    is_pinned: { required: true, fillable: true, default: false, validation: { rule: schema.boolean() } },
  },
})
