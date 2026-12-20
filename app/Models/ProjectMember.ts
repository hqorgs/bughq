import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'ProjectMember',
  table: 'project_members',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: true },
  indexes: [
    { name: 'project_members_project', columns: ['project_id'] },
    { name: 'project_members_project_email', columns: ['project_id', 'email'], unique: true },
    { name: 'project_members_email', columns: ['email'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    email: { required: true, fillable: true, validation: { rule: schema.string().max(255) } },
    role: { required: true, fillable: true, default: 'member', validation: { rule: schema.string().max(20) } },
  },
})
