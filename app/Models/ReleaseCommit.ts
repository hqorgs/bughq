import { defineModel } from '@stacksjs/orm'
import { schema } from '@stacksjs/validation'

export default defineModel({
  name: 'ReleaseCommit',
  table: 'release_commits',
  primaryKey: 'id',
  autoIncrement: false,
  traits: { useTimestamps: false },
  indexes: [
    { name: 'idx_release_commits_release', columns: ['release_id', 'committed_at'] },
    { name: 'idx_release_commits_project', columns: ['project_id', 'committed_at'] },
  ],
  attributes: {
    id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    release_id: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    project_id: { required: true, fillable: true, validation: { rule: schema.string().max(128) } },
    sha: { required: true, fillable: true, validation: { rule: schema.string().max(64) } },
    author_name: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(160).optional() } },
    author_email: { required: false, nullable: true, fillable: true, validation: { rule: schema.string().max(255).optional() } },
    message: { required: true, fillable: true, validation: { rule: schema.string() } },
    files_json: { type: 'json', required: true, fillable: true, default: '[]', validation: { rule: schema.string() } },
    committed_at: { required: true, fillable: true, validation: { rule: schema.string() } },
  },
})
