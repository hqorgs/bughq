import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CronMonitor',
  table: 'cron_monitors',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'cron_monitors_project_slug_unique', columns: ['project_id', 'slug'], unique: true },
    { name: 'idx_cron_monitors_project', columns: ['project_id', 'enabled'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    slug: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    name: { required: true, fillable: true, validation: { rule: schema.string().max(160) } },
    schedule: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    timezone: { required: true, fillable: true, default: 'UTC', validation: { rule: schema.string().max(64) } },
    checkin_margin_min: { required: true, fillable: true, default: 5, validation: { rule: schema.number().integer() } },
    max_runtime_min: { required: true, fillable: true, default: 30, validation: { rule: schema.number().integer() } },
    status: { required: true, fillable: true, default: 'waiting', validation: { rule: schema.string().max(32) } },
    last_checkin_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    next_expected_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    enabled: { required: true, fillable: true, default: true, validation: { rule: schema.boolean() } },
  },
})
