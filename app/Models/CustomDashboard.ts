import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CustomDashboard',
  table: 'custom_dashboards',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'idx_custom_dashboards_project', columns: ['project_id', 'updated_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    user_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    title: { required: true, fillable: true, validation: { rule: schema.string().max(160) } },
    description: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    widgets_json: { type: 'json', required: true, fillable: true, default: '[]', validation: { rule: schema.string() } },
  },
})
