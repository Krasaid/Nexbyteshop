import { parseArgs, isDeepStrictEqual as equal } from 'node:util';
import { pathToFileURL } from 'node:url';
import { backup, commit, fieldsOf, readBackup, requireEmulator, snapshot } from './firestore-local.mjs';
import { migrate, reconcile } from './catalog-migration.mjs';

export async function run(args) {
  requireEmulator();
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: {
    apply: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, file: { type: 'string' }
  } });
  const [action] = positionals;
  if (positionals.length !== 1 || (values.apply && values['dry-run'])) throw new Error('Argumentos incompatibles.');
  if (action === 'backup') {
    if (!values.file || values.apply || values['dry-run']) throw new Error('Usa backup --file <archivo nuevo>.');
    return { documents: await backup(values.file) };
  }
  const current = await snapshot();
  if (action === 'reconcile') return reconcile(fieldsOf(current));
  if (!values.file) throw new Error('Se requiere --file con el respaldo previo.');
  const saved = readBackup(values.file);
  const fields = fieldsOf(saved.docs);
  let target;
  if (action === 'restore') {
    if (Object.keys(current).length) throw new Error('Restaurar requiere un emulador vacío.');
    target = fields;
  } else if (action === 'migrate' || action === 'rollback') {
    const migrated = migrate(fields, Date.parse(saved.createdAt));
    const undo = action === 'rollback';
    if (!equal(fieldsOf(current), undo ? migrated : fields)) throw new Error('Estado distinto al esperado. No se sobrescribirá.');
    target = undo ? fields : migrated;
  } else throw new Error('Operación desconocida.');
  const apply = values.apply === true;
  return { mode: apply ? 'aplicado' : 'dry-run', writes: await commit(current, target, apply) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).then(console.log).catch(error => {
    console.error(error.name === 'ZodError' ? 'Esquema inválido. Revisar el origen.' : error.message);
    process.exitCode = 1;
  });
}
