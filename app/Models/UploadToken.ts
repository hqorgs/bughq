import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'UploadToken',
  table: 'upload_tokens',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'upload_tokens_hash_unique', columns: ['token_hash'], unique: true },
    { name: 'upload_tokens_project', columns: ['project_id'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(32) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    name: { required: true, fillable: true, validation: { rule: schema.string().max(120) } },
    token_hash: { required: true, unique: true, fillable: true, validation: { rule: schema.string().max(64) } },
    token_prefix: { required: true, fillable: true, validation: { rule: schema.string().max(24) } },
    created_by: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    last_used_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    revoked_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
    created_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
