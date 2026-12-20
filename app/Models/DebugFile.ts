import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'DebugFile',
  table: 'debug_files',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'debug_files_identity', columns: ['project_id', 'kind', 'debug_id'], unique: true },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    kind: { required: true, fillable: true, validation: { rule: schema.string().max(16) } },
    debug_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    code_name: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(255).optional() } },
    arch: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(32).optional() } },
    release: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(128).optional() } },
    symbol_count: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    size_bytes: { required: true, fillable: true, default: 0, validation: { rule: schema.number().integer() } },
    content: { required: true, fillable: true, validation: { rule: schema.string() } },
    uploaded_by: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(32).optional() } },
    created_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
