import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'CronCheckin',
  table: 'cron_checkins',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'idx_cron_checkins_monitor', columns: ['monitor_id', 'started_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    monitor_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    status: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    duration_ms: { type: 'float', required: false, nullable: true, fillable: true, validation: { rule: schema.number().optional() } },
    environment: { required: true, fillable: true, default: 'production', validation: { rule: schema.string().max(64) } },
    payload_json: { type: 'json', required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    started_at: { required: true, fillable: true, validation: { rule: schema.string() } },
    completed_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
  },
})
