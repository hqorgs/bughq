import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'SessionReplay',
  table: 'session_replays',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'session_replays_project_session_unique', columns: ['project_id', 'session_id'], unique: true },
    { name: 'idx_replays_project', columns: ['project_id', 'started_at'] },
    { name: 'idx_replays_issue', columns: ['issue_id'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    session_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    issue_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    url: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    environment: { required: true, fillable: true, default: 'production', validation: { rule: schema.string().max(64) } },
    release: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(128).optional() } },
    browser: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(128).optional() } },
    os: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(128).optional() } },
    user_id: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(128).optional() } },
    duration_ms: { type: 'float', required: true, fillable: true, default: 0, validation: { rule: schema.number() } },
    error_count: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    click_count: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    dead_clicks: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    rage_clicks: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    segment_count: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    started_at: { required: true, fillable: true, validation: { rule: schema.string() } },
    ended_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
