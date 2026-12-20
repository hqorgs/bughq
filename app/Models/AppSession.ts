import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'AppSession',
  table: 'app_sessions',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'app_sessions_project_id_unique', columns: ['project_id', 'id'], unique: true },
    { name: 'app_sessions_release', columns: ['project_id', 'release', 'started_at'] },
  ],
  attributes: {
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    release: { required: true, fillable: true, default: '', validation: { rule: schema.string().max(128) } },
    environment: { required: true, fillable: true, default: 'production', validation: { rule: schema.string().max(64) } },
    platform: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(16).optional() } },
    status: { required: true, fillable: true, default: 'ok', validation: { rule: schema.string().max(16) } },
    errors: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    user_hash: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(64).optional() } },
    started_at: { required: true, fillable: true, validation: { rule: schema.string() } },
    updated_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
