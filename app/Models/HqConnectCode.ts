import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'HqConnectCode',
  table: 'hq_connect_codes',
  primaryKey: 'code_hash',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'hq_connect_codes_expires_at', columns: ['expires_at'] },
  ],
  attributes: {
    code_hash: { required: true, fillable: false, validation: { rule: schema.string().max(64) } },
    app: { required: true, fillable: false, validation: { rule: schema.string().max(64) } },
    status: { required: true, fillable: false, validation: { rule: schema.string().max(16) } },
    sealed_grant: { required: false, nullable: true, fillable: false, validation: { rule: schema.string().optional() } },
    claim: { required: false, nullable: true, fillable: false, validation: { rule: schema.string().max(36).optional() } },
    failed_attempts: { required: true, fillable: false, default: 0, validation: { rule: schema.number().integer() } },
    expires_at: { required: true, fillable: false, validation: { rule: schema.number().integer() } },
  },
})
