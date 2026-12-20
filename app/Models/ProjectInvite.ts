import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'ProjectInvite',
  table: 'project_invites',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'project_invites_token', columns: ['token'], unique: true },
    { name: 'project_invites_project_email', columns: ['project_id', 'email'], unique: true },
    { name: 'project_invites_email', columns: ['email'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    email: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    token: { required: true, unique: true, fillable: true, validation: { rule: schema.string().max(255) } },
    invited_by: { required: false, nullable: true, fillable: true, validation: { rule: schema.number().integer().optional() } },
    delivery_status: { required: true, fillable: true, default: 'pending', validation: { rule: schema.string().max(20) } },
    delivery_error: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(500).optional() } },
    delivered_at: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().optional() } },
  },
})
