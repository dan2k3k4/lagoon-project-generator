import { useEffect, useRef, useState } from 'react';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import hljs from 'highlight.js/lib/core';
import yamlLang from 'highlight.js/lib/languages/yaml';
import dockerfileLang from 'highlight.js/lib/languages/dockerfile';
import {
  Trash2,
  Download,
  FileCode,
  ExternalLink,
  Check,
  Copy,
  Layout,
  Settings,
  Zap,
  Globe,
  Activity,
  Route,
  Archive,
  KeyRound,
  HardDrive,
  ArrowLeftRight,
  Network,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

import { LagoonProject, LagoonProjectInput, LagoonProjectSchema, ServiceType, GeneratedFile, SERVICE_TYPES, VOLUME_TYPES, MAX_VOLUMES, serviceRefPaths, renameVolumeMounts } from './types';
import { SERVICE_DEFAULTS, PRESETS, environment } from './constants';
import { generateAllFiles } from './generator';
import { parseImport } from './importer';
import LAGOON_IMAGES from './lagoon-images.json';
import { cn, inputCls, labelCls, cardCls, hintCls, SectionHeader, AddButton, SmallAdd, RemoveButton, ServiceSelect } from './ui';
import { EnvironmentCard, RoutesEditor, AutogeneratePathRoutes } from './EnvironmentCard';

// validate uselagoon/* images against the Docker Hub snapshot (npm run update-images)
function imageStatus(image?: string): 'ok' | 'unknown' | null {
  const m = (image ?? '').match(/^(?:docker\.io\/)?uselagoon\/([^:@/]+)/);
  if (!m) return null;
  return LAGOON_IMAGES.images.includes(m[1]) ? 'ok' : 'unknown';
}

hljs.registerLanguage('yaml', yamlLang);
hljs.registerLanguage('dockerfile', dockerfileLang);

function CodeView({ path, content }: { path: string; content: string }) {
  const language = path.endsWith('.dockerfile') || path.endsWith('Dockerfile') ? 'dockerfile' : 'yaml';
  const html = hljs.highlight(content, { language }).value;
  return <pre className="whitespace-pre-wrap hljs" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default function App() {
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedFile[]>([]);
  const [activeTab, setActiveTab] = useState<string>('');
  const [copySuccess, setCopySuccess] = useState<string | null>(null);
  const [preset, setPreset] = useState<string>('Drupal');
  const [issues, setIssues] = useState<string[]>([]);
  const [importText, setImportText] = useState('');
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const {
    register,
    control,
    watch,
    getValues,
    setValue,
    reset,
    formState: { errors },
  } = useForm<LagoonProjectInput, any, LagoonProject>({
    resolver: zodResolver(LagoonProjectSchema),
    defaultValues: PRESETS.Drupal,
    mode: 'onChange',
  });

  const services = useWatch({ control, name: 'services' }) ?? [];
  const serviceNames = services.map(s => s.name);
  const backupsEnabled = useWatch({ control, name: 'backupsEnabled' });
  const autogenerateEnabled = useWatch({ control, name: 'autogenerateEnabled' });

  const { fields: serviceFields, append: appendService, remove: removeService } = useFieldArray({ control, name: 'services' });
  const { fields: preRolloutFields, append: appendPreRollout, remove: removePreRollout } = useFieldArray({ control, name: 'tasks.preRollout' });
  const { fields: postRolloutFields, append: appendPostRollout, remove: removePostRollout } = useFieldArray({ control, name: 'tasks.postRollout' });
  const { fields: environmentFields, append: appendEnvironment, remove: removeEnvironment } = useFieldArray({ control, name: 'environments' });
  const { fields: registryFields, append: appendRegistry, remove: removeRegistry } = useFieldArray({ control, name: 'containerRegistries' });
  const { fields: volumeFields, append: appendVolume, remove: removeVolume } = useFieldArray({ control, name: 'volumes' });
  const { fields: policyFields, append: appendPolicy, remove: removePolicy } = useFieldArray({ control, name: 'networkPolicies' });

  const loadPreset = (name: string) => {
    setPreset(name);
    setImportMsg(null);
    reset(PRESETS[name]);
  };

  // last non-empty name per service / volume index, so a rename can carry its references along
  const knownNames = useRef<string[]>([]);
  const knownVolumes = useRef<string[]>([]);

  // live regeneration: any form change re-renders the files on the right
  useEffect(() => {
    const regenerate = (values: unknown) => {
      const parsed = LagoonProjectSchema.safeParse(values);
      if (parsed.success) {
        const files = generateAllFiles(parsed.data);
        setGeneratedFiles(files);
        setActiveTab(prev => (files.some(f => f.path === prev) ? prev : files[0].path));
      }
      setIssues(parsed.success ? [] : parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`));
    };
    const syncNames = () => {
      knownNames.current = (getValues('services') ?? []).map(s => s.name);
      knownVolumes.current = (getValues('volumes') ?? []).map(v => v.name);
    };
    syncNames();
    regenerate(watch());
    const subscription = watch((values, { name }) => {
      const renamed = /^services\.(\d+)\.name$/.exec(name ?? '');
      if (renamed) {
        const i = Number(renamed[1]);
        const [from, to] = [knownNames.current[i], values.services?.[i]?.name];
        // ponytail: an empty name keeps the old one, so refs follow once typing resumes
        if (from && to && from !== to) {
          serviceRefPaths(getValues(), from).forEach(path => setValue(path as any, to));
          knownNames.current[i] = to;
        }
      } else if (/^volumes\.\d+\.name$/.test(name ?? '')) {
        const i = Number(name!.split('.')[1]);
        const [from, to] = [knownVolumes.current[i], values.volumes?.[i]?.name];
        if (from && to && from !== to) {
          (getValues('services') ?? []).forEach((svc, s) => {
            const next = renameVolumeMounts(svc.volumes, from, to);
            if (next !== (svc.volumes ?? '')) setValue(`services.${s}.volumes`, next);
          });
          knownVolumes.current[i] = to;
        }
      } else {
        syncNames();
      }
      regenerate(getValues());
    });
    return () => subscription.unsubscribe();
  }, [watch, getValues, setValue]);

  const doImport = () => {
    try {
      const { kind, project, warnings } = parseImport(importText);
      reset({ ...watch(), ...project });
      setImportMsg({ ok: true, text: `Imported ${kind}.${warnings.length ? ' ' + warnings.join(' · ') : ''}` });
    } catch (e: any) {
      setImportMsg({ ok: false, text: e.message });
    }
  };

  const downloadZip = async () => {
    const { default: JSZip } = await import('jszip'); // only needed on click
    const zip = new JSZip();
    generatedFiles.forEach(file => zip.file(file.path, file.content));
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${watch('projectName')}-lagoon-config.zip`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopySuccess(id);
    setTimeout(() => setCopySuccess(null), 2000);
  };

  const handleServiceTypeChange = (index: number, type: ServiceType) => {
    const defaults = SERVICE_DEFAULTS[type];
    setValue(`services.${index}.type`, type);
    setValue(`services.${index}.image`, defaults.image);
    setValue(`services.${index}.persistent`, defaults.persistent ?? '');
    setValue(`services.${index}.persistentName`, defaults.persistentName ?? '');
    setValue(`services.${index}.buildSteps`, defaults.buildSteps);
  };

  const taskFields = (kind: 'preRollout' | 'postRollout', fields: typeof preRolloutFields, remove: (i: number) => void) =>
    fields.map((field, index) => (
      <div key={field.id} className="p-3 border border-[#141414]/10 rounded-lg space-y-2">
        <div className="flex gap-2">
          <input aria-label="Name" {...register(`tasks.${kind}.${index}.name`)} placeholder="Name" className={cn(inputCls, 'flex-1 text-[10px]')} />
          <ServiceSelect names={serviceNames} {...register(`tasks.${kind}.${index}.service`)} />
          <RemoveButton onClick={() => remove(index)} size={12} />
        </div>
        <textarea aria-label="Command" {...register(`tasks.${kind}.${index}.command`)} placeholder="Command" className={cn(inputCls, 'text-[10px] resize-none')} rows={2} />
        <div className="flex gap-2">
          <input aria-label="Shell (e.g. bash)" {...register(`tasks.${kind}.${index}.shell`)} placeholder="Shell (e.g. bash)" className={cn(inputCls, 'flex-1 text-[10px]')} />
          <input aria-label="When condition" {...register(`tasks.${kind}.${index}.when`)} placeholder='When (e.g. LAGOON_ENVIRONMENT_TYPE == "production")' className={cn(inputCls, 'flex-[2] text-[10px]')} />
          <input aria-label="Container" {...register(`tasks.${kind}.${index}.container`)} placeholder="Container" className={cn(inputCls, 'flex-1 text-[10px]')} />
          <input aria-label="Weight" {...register(`tasks.${kind}.${index}.weight`)} placeholder="Weight" title="Tasks run in ascending weight order" className={cn(inputCls, 'w-16 text-[10px]')} />
        </div>
      </div>
    ));

  return (
    <div className="min-h-screen bg-[#E4E3E0] text-[#141414] font-sans selection:bg-[#141414] selection:text-[#E4E3E0]">
      <header className="border-b border-[#141414] p-6 flex justify-between items-center bg-white/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[#141414] rounded-full flex items-center justify-center text-[#E4E3E0]">
            <Zap size={24} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight uppercase italic font-serif">Lagoon Project Generator</h1>
            <p className="text-[10px] uppercase tracking-widest opacity-75 font-mono">Amazee.io Infrastructure Tool</p>
          </div>
        </div>
        <nav className="flex items-center gap-6 text-xs font-mono">
          <a href="https://docs.lagoon.sh/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center min-h-12 min-w-12 px-2 hover:underline">DOCS</a>
          <a href="https://github.com/lagoon-examples" target="_blank" rel="noopener noreferrer" className="hidden sm:inline-flex items-center min-h-12 px-2 hover:underline">EXAMPLES</a>
          <a href="https://github.com/uselagoon/lagoon" target="_blank" rel="noopener noreferrer" className="hidden sm:inline-flex items-center min-h-12 px-2 hover:underline">SOURCE</a>
          <a href="https://www.amazee.io/" target="_blank" rel="noopener noreferrer" className="hidden md:flex items-center gap-1 min-h-12 px-2 hover:underline">
            AMAZEE.IO <ExternalLink size={12} />
          </a>
        </nav>
      </header>

      <datalist id="uselagoon-images">
        {LAGOON_IMAGES.images.map(name => <option key={name} value={`uselagoon/${name}:latest`} />)}
      </datalist>

      <main className="max-w-[96rem] mx-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-8">

          {/* Presets */}
          <div className="flex gap-2">
            {Object.keys(PRESETS).map(name => (
              <button
                key={name}
                type="button"
                onClick={() => loadPreset(name)}
                className={cn(
                  'flex-1 min-h-12 rounded-full text-[10px] font-mono uppercase tracking-wider border border-[#141414] transition-colors',
                  preset === name ? 'bg-[#141414] text-[#E4E3E0]' : 'bg-white hover:bg-[#141414]/5'
                )}
              >
                {name}
              </button>
            ))}
          </div>

          {/* Import existing config */}
          <section className={cardCls}>
            <details>
              <summary className="flex items-center gap-2 cursor-pointer select-none">
                <FileCode size={18} className="opacity-75" />
                <h2 className="font-serif italic text-lg">Import Existing Config</h2>
              </summary>
              <div className="mt-4 space-y-3">
                <p className="text-[10px] font-mono opacity-75 leading-relaxed">
                  Paste an existing .lagoon.yml (tasks, environments, routes, backups, …) or a Lagoon
                  docker-compose.yml (services) and the form updates to match.
                </p>
                <textarea aria-label="Existing .lagoon.yml or docker-compose.yml"
                  value={importText}
                  onChange={e => setImportText(e.target.value)}
                  rows={8}
                  placeholder={'docker-compose-yaml: docker-compose.yml\n\ntasks:\n  post-rollout:\n    - run: ...'}
                  className={cn(inputCls, 'resize-y bg-[#f5f5f5]')}
                />
                <button type="button" onClick={doImport} disabled={!importText.trim()} className="w-full min-h-12 bg-[#141414] text-[#E4E3E0] rounded-xl text-xs font-bold tracking-widest uppercase hover:bg-[#333] transition-colors disabled:opacity-30">
                  IMPORT
                </button>
                {importMsg && (
                  <p role="status" className={cn('text-[10px] font-mono leading-relaxed', importMsg.ok ? 'text-emerald-600' : 'text-red-700')}>
                    {importMsg.text}
                  </p>
                )}
              </div>
            </details>
          </section>

          {/* Project Core */}
          <section className={cardCls}>
            <SectionHeader icon={<Settings size={18} />} title="Project Core" />
            <div className="space-y-4">
              <div>
                <label className={labelCls}>Project Name</label>
                <input aria-label="Project Name" {...register('projectName')} className={cn(inputCls, 'p-3 text-sm bg-[#f5f5f5]')} placeholder="e.g. my-awesome-app" />
                {errors.projectName && <p className="text-red-700 text-[10px] font-mono mt-1">{errors.projectName.message}</p>}
              </div>
              <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                <input type="checkbox" {...register('gitSha')} className="accent-[#141414]" />
                Inject Git SHA (<span className="opacity-75">environment_variables.git_sha</span>)
              </label>
            </div>
          </section>

          {/* Autogenerated Routes */}
          <section className={cardCls}>
            <SectionHeader icon={<Route size={18} />} title="Autogenerated Routes" />
            <div className="space-y-4">
              <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                <input type="checkbox" {...register('autogenerateEnabled')} className="accent-[#141414]" />
                Enable autogenerated routes
              </label>
              {!autogenerateEnabled && (
                <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                  <input type="checkbox" {...register('autogenerateAllowPullrequests')} className="accent-[#141414]" />
                  Still allow for pull request environments
                </label>
              )}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Insecure Traffic</label>
                  <select aria-label="Insecure Traffic" {...register('autogenerateInsecure')} className={inputCls}>
                    <option value="Redirect">Redirect</option>
                    <option value="Allow">Allow</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Prefixes (comma separated)</label>
                  <input aria-label="Prefixes (comma separated)" {...register('autogeneratePrefixes')} placeholder="www, de, fr" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Ingress Class</label>
                  <input aria-label="Ingress Class" {...register('autogenerateIngressClass')} placeholder="cluster default" className={inputCls} />
                </div>
                <label className="flex items-center gap-2 text-xs font-mono cursor-pointer self-end pb-2">
                  <input type="checkbox" {...register('autogenerateTlsAcme')} className="accent-[#141414]" />
                  TLS (Let's Encrypt)
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs font-mono cursor-pointer" title="idling.amazee.io/disable-request-verification">
                <input type="checkbox" {...register('autogenerateDisableRequestVerification')} className="accent-[#141414]" />
                Skip the bot check when waking idled environments
              </label>
              <AutogeneratePathRoutes control={control} register={register} name="autogeneratePathRoutes" label="Path Routes (path on one service's route → another service)" serviceNames={serviceNames} />
            </div>
          </section>

          {/* Backups */}
          <section className={cardCls}>
            <SectionHeader icon={<Archive size={18} />} title="Backups (Production)" />
            <div className="space-y-4">
              <label className="flex items-center gap-2 text-xs font-mono cursor-pointer">
                <input type="checkbox" {...register('backupsEnabled')} className="accent-[#141414]" />
                Customize backup schedule &amp; retention
              </label>
              {backupsEnabled && (
                <>
                  <div>
                    <label className={labelCls}>Schedule (cron, M = random minute)</label>
                    <input aria-label="Schedule (cron, M = random minute)" {...register('backupSchedule')} className={inputCls} />
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(['hourly', 'daily', 'weekly', 'monthly'] as const).map(period => (
                      <div key={period}>
                        <label className={labelCls}>{period}</label>
                        <input aria-label={period} type="number" min={0} {...register(`backupRetention.${period}`)} className={inputCls} />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>

          {/* Container Registries */}
          <section className={cardCls}>
            <SectionHeader
              icon={<KeyRound size={18} />}
              title="Container Registries"
              action={<AddButton label="ADD REGISTRY" onClick={() => appendRegistry({ name: 'my-registry', url: '', username: '' })} />}
            />
            <div className="space-y-2">
              {registryFields.length === 0 && <p className="text-[10px] font-mono opacity-75">None — public images only.</p>}
              {registryFields.map((field, index) => (
                <div key={field.id} className="flex gap-2 items-start">
                  <input aria-label="Name" {...register(`containerRegistries.${index}.name`)} placeholder="Name" className={cn(inputCls, 'flex-1 text-[10px]')} />
                  <input aria-label="URL (empty = Docker Hub)" {...register(`containerRegistries.${index}.url`)} placeholder="URL (empty = Docker Hub)" className={cn(inputCls, 'flex-[2] text-[10px]')} />
                  <input aria-label="Username" {...register(`containerRegistries.${index}.username`)} placeholder="Username" className={cn(inputCls, 'flex-1 text-[10px]')} />
                  <RemoveButton onClick={() => removeRegistry(index)} size={12} />
                </div>
              ))}
              {registryFields.length > 0 && (
                <p className="text-[10px] font-mono opacity-75">
                  Set passwords as Lagoon variables: REGISTRY_&lt;NAME&gt;_PASSWORD (scope: container_registry).
                </p>
              )}
            </div>
          </section>

          {/* Network Policies */}
          <section className={cardCls}>
            <SectionHeader
              icon={<Network size={18} />}
              title="Network Policies"
              action={<AddButton label="ADD POLICY" onClick={() => appendPolicy({ service: serviceNames[0] ?? '', sameOrganization: true, organizations: '', projects: '' })} />}
            />
            <div className="space-y-2">
              {policyFields.length === 0 && <p className={hintCls}>None: other Lagoon environments can't reach your services (the default).</p>}
              {policyFields.map((field, index) => (
                <div key={field.id} className="p-3 border border-[#141414]/10 rounded-lg space-y-2">
                  <div className="flex gap-2 items-center">
                    <ServiceSelect names={serviceNames} {...register(`networkPolicies.${index}.service`)} />
                    <label className="flex items-center gap-2 text-[10px] font-mono cursor-pointer">
                      <input type="checkbox" {...register(`networkPolicies.${index}.sameOrganization`)} className="accent-[#141414]" />
                      My organization
                    </label>
                    <RemoveButton onClick={() => removePolicy(index)} size={12} />
                  </div>
                  <div className="flex gap-2">
                    <input aria-label="Other organizations (comma separated)" {...register(`networkPolicies.${index}.organizations`)} placeholder="Other organizations (comma separated)" className={cn(inputCls, 'flex-1 text-[10px]')} />
                    <input aria-label="Projects (comma separated)" {...register(`networkPolicies.${index}.projects`)} placeholder="Projects (comma separated)" className={cn(inputCls, 'flex-1 text-[10px]')} />
                  </div>
                  {errors.networkPolicies?.[index]?.organizations && <p className="text-red-700 text-[10px] font-mono">{errors.networkPolicies[index].organizations.message}</p>}
                </div>
              ))}
              {policyFields.length > 0 && (
                <p className={hintCls}>
                  Lets other projects on the same cluster connect to the service. Per-environment policies and
                  environment-type / exclude filters aren't in this form; add them to .lagoon.yml by hand.
                </p>
              )}
            </div>
          </section>

          {/* Services */}
          <section className={cardCls}>
            <SectionHeader
              icon={<Layout size={18} />}
              title="Services"
              action={<AddButton label="ADD SERVICE" onClick={() => appendService({ name: 'new-service', type: 'basic', image: SERVICE_DEFAULTS.basic.image, persistent: '', persistentName: '', persistentSize: '', lagoonName: '', autogeneratedRoute: '', port: '', buildSteps: '', volumes: '' })} />}
            />
            <div className="space-y-4">
              {serviceFields.map((field, index) => (
                <div key={field.id} className="p-4 border border-[#141414] rounded-xl bg-[#fcfcfc] relative group space-y-3">
                  <button type="button" onClick={() => removeService(index)} aria-label={`Remove service ${services[index]?.name ?? ''}`} title="Remove service" className="absolute -top-3 -right-3 w-8 h-8 bg-red-700 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100 transition-opacity shadow-lg"><Trash2 size={12} /></button>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls}>Name</label>
                      <input aria-label="Name" {...register(`services.${index}.name`)} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Lagoon Type</label>
                      <select aria-label="Lagoon Type"
                        value={services[index]?.type}
                        onChange={(e) => handleServiceTypeChange(index, e.target.value as ServiceType)}
                        className={inputCls}
                      >
                        {SERVICE_TYPES.map(type => <option key={type} value={type}>{type}{SERVICE_DEFAULTS[type].deprecated ? ' (deprecated)' : ''}</option>)}
                      </select>
                    </div>
                  </div>
                  {SERVICE_DEFAULTS[services[index]?.type ?? 'basic'].deprecated && (
                    <p className="text-amber-600 text-[10px] font-mono">{SERVICE_DEFAULTS[services[index]!.type].deprecated}</p>
                  )}
                  {services[index]?.type === 'external' && (
                    <div className="grid grid-cols-2 gap-3">
                      <p className={cn(hintCls, 'col-span-2')}>Points at a service in another Lagoon environment (or any DNS name) via lagoon.external.service.</p>
                      {(['name', 'project', 'environment', 'domain'] as const).map(key => (
                        <div key={key}>
                          <label className={labelCls}>{key === 'name' ? 'Target service' : key}</label>
                          <input aria-label={key === 'name' ? 'Target service' : key} {...register(`services.${index}.external.${key}`)} placeholder={key === 'domain' ? 'or external DNS name' : ''} className={inputCls} />
                        </div>
                      ))}
                    </div>
                  )}
                  <div>
                    <label className={labelCls}>Image</label>
                    <input aria-label="Image" list="uselagoon-images" {...register(`services.${index}.image`)} className={inputCls} />
                    {imageStatus(services[index]?.image) === 'ok' && (
                      <p className="text-emerald-600 text-[10px] font-mono mt-1 flex items-center gap-1"><Check size={10} /> found on Docker Hub (uselagoon)</p>
                    )}
                    {imageStatus(services[index]?.image) === 'unknown' && (
                      <p className="text-red-700 text-[10px] font-mono mt-1">not found in uselagoon org (snapshot {LAGOON_IMAGES.updated})</p>
                    )}
                  </div>
                  <details>
                    <summary className="text-[10px] font-mono uppercase opacity-75 cursor-pointer select-none">Advanced (optional)</summary>
                    <div className="mt-3 space-y-3">
                      <p className="text-[10px] font-mono opacity-75 leading-relaxed">
                        Empty fields fall back to Lagoon's defaults, which work well for most
                        projects — you usually don't need to change anything here. Increasing
                        storage sizes or persistence can affect hosting costs.
                      </p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className={labelCls}>Persistent Path</label>
                          <input aria-label="Persistent Path" {...register(`services.${index}.persistent`)} placeholder="/app/files/" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Persistent Name (share volume of)</label>
                          <input aria-label="Persistent Name (share volume of)" {...register(`services.${index}.persistentName`)} placeholder="nginx" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Persistent Size</label>
                          <input aria-label="Persistent Size" {...register(`services.${index}.persistentSize`)} placeholder="5Gi" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Pod Group (lagoon.name)</label>
                          <input aria-label="Pod Group (lagoon.name)" {...register(`services.${index}.lagoonName`)} placeholder="nginx" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Autogenerated Route</label>
                          <select aria-label="Autogenerated Route" {...register(`services.${index}.autogeneratedRoute`)} className={inputCls}>
                            <option value="">Default</option>
                            <option value="true">true</option>
                            <option value="false">false</option>
                          </select>
                        </div>
                        <div>
                          <label className={labelCls}>Port (lagoon.service.port)</label>
                          <input aria-label="Port (lagoon.service.port)" {...register(`services.${index}.port`)} placeholder="3000" className={inputCls} />
                        </div>
                      </div>
                      {VOLUME_TYPES.includes(services[index]?.type ?? 'none') && volumeFields.length > 0 && (
                        <div>
                          <label className={labelCls}>Additional Volumes (volume:/path, one per line)</label>
                          <textarea aria-label="Additional Volumes (volume:/path, one per line)" {...register(`services.${index}.volumes`)} rows={2} placeholder={`${watch('volumes')?.[0]?.name ?? 'extravol'}:/extra`} className={cn(inputCls, 'resize-none')} />
                        </div>
                      )}
                      {SERVICE_DEFAULTS[services[index]?.type ?? 'basic'].build && (
                        <div>
                          <label className={labelCls}>Dockerfile Build Steps (one per line)</label>
                          <textarea aria-label="Dockerfile Build Steps (one per line)" {...register(`services.${index}.buildSteps`)} rows={2} className={cn(inputCls, 'resize-none')} />
                        </div>
                      )}
                    </div>
                  </details>
                </div>
              ))}
            </div>
          </section>

          {/* Additional Volumes */}
          <section className={cardCls}>
            <SectionHeader
              icon={<HardDrive size={18} />}
              title="Additional Volumes"
              action={volumeFields.length < MAX_VOLUMES && <AddButton label="ADD VOLUME" onClick={() => appendVolume({ name: `vol${volumeFields.length + 1}`, size: '', backup: true })} />}
            />
            <div className="space-y-2">
              {volumeFields.length === 0 && (
                <p className={hintCls}>
                  Extra persistent volumes, mounted per service under Services → Advanced. Lagoon recommends these
                  over -persistent service types for new projects. Up to {MAX_VOLUMES}.
                </p>
              )}
              {volumeFields.map((field, index) => (
                <div key={field.id} className="flex gap-2 items-center">
                  <input aria-label="Name" {...register(`volumes.${index}.name`)} placeholder="Name" className={cn(inputCls, 'flex-1 text-[10px]')} />
                  <input aria-label="Size (default 5Gi)" {...register(`volumes.${index}.size`)} placeholder="Size (default 5Gi)" className={cn(inputCls, 'flex-1 text-[10px]')} />
                  <label className="flex items-center gap-1 text-[10px] font-mono cursor-pointer whitespace-nowrap">
                    <input type="checkbox" {...register(`volumes.${index}.backup`)} className="accent-[#141414]" /> Backup
                  </label>
                  <RemoveButton onClick={() => removeVolume(index)} size={12} />
                </div>
              ))}
            </div>
          </section>

          {/* Rollout Tasks */}
          <section className={cardCls}>
            <SectionHeader icon={<Activity size={18} />} title="Rollout Tasks" />
            <div className="space-y-6">
              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="text-[10px] font-mono uppercase opacity-75">Pre-Rollout</label>
                  <SmallAdd label="ADD" onClick={() => appendPreRollout({ name: '', command: '', service: serviceNames[0] ?? 'cli', container: '', shell: '', when: '', weight: '' })} />
                </div>
                <div className="space-y-2">{taskFields('preRollout', preRolloutFields, removePreRollout)}</div>
              </div>
              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="text-[10px] font-mono uppercase opacity-75">Post-Rollout</label>
                  <SmallAdd label="ADD" onClick={() => appendPostRollout({ name: '', command: '', service: serviceNames[0] ?? 'cli', container: '', shell: '', when: '', weight: '' })} />
                </div>
                <div className="space-y-2">{taskFields('postRollout', postRolloutFields, removePostRollout)}</div>
              </div>
            </div>
          </section>

          {/* Environments */}
          <section className={cardCls}>
            <SectionHeader
              icon={<Globe size={18} />}
              title="Environments"
              action={<AddButton label="ADD ENV" onClick={() => appendEnvironment(environment('new-env'))} />}
            />
            <div className="space-y-6">
              {environmentFields.map((field, envIndex) => (
                <EnvironmentCard key={field.id} control={control} register={register} envIndex={envIndex} serviceNames={serviceNames} onRemove={() => removeEnvironment(envIndex)} />
              ))}
            </div>
          </section>

          {/* Production Routes (active/standby) */}
          <section className={cardCls}>
            <SectionHeader icon={<ArrowLeftRight size={18} />} title="Active / Standby Routes" />
            <div className="space-y-4">
              <p className={hintCls}>
                Only for projects with active/standby production environments set up in Lagoon. These routes
                (production_routes) move between the two environments on a switch — don't repeat them under an
                environment's custom routes. Services must exist in both branches.
              </p>
              <RoutesEditor control={control} register={register} name="productionRoutes.active" label="Active routes" serviceNames={serviceNames} />
              <RoutesEditor control={control} register={register} name="productionRoutes.standby" label="Standby routes" serviceNames={serviceNames} />
            </div>
          </section>

        </div>

        <div className="lg:col-span-7">
          <div className="lg:sticky lg:top-28 bg-[#282c34] rounded-2xl overflow-hidden shadow-[8px_8px_0px_0px_rgba(20,20,20,0.2)] min-h-[600px] h-[calc(100vh-13rem)] flex flex-col">
            <div className="p-4 border-b border-white/10 flex justify-between items-center bg-white/5">
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {generatedFiles.length > 0 ? (
                  generatedFiles.map(file => (
                    <button key={file.path} type="button" aria-pressed={activeTab === file.path} onClick={() => setActiveTab(file.path)} className={cn('px-4 min-h-12 rounded-full text-[10px] font-mono transition-all whitespace-nowrap', activeTab === file.path ? 'bg-[#E4E3E0] text-[#141414]' : 'text-white/50 hover:text-white hover:bg-white/10')}>
                      {file.path}
                    </button>
                  ))
                ) : (
                  <div className="text-white/30 text-[10px] font-mono py-1.5 italic">No files generated yet...</div>
                )}
              </div>
              {issues.length > 0 && (
                <span className="text-amber-400/80 text-[10px] font-mono whitespace-nowrap px-3" title="The form has validation errors; showing the last valid output.">
                  ⚠ {issues.length} form error{issues.length > 1 ? 's' : ''}
                </span>
              )}
              {generatedFiles.length > 0 && (
                <button onClick={downloadZip} className="flex items-center gap-2 bg-[#E4E3E0] text-[#141414] px-4 min-h-12 rounded-full text-[10px] font-bold hover:scale-105 transition-transform whitespace-nowrap">
                  <Download size={14} /> DOWNLOAD ALL (.ZIP)
                </button>
              )}
            </div>

            {issues.length > 0 && (
              <ul aria-label="Form errors" className="px-6 py-3 border-b border-white/10 bg-amber-400/10 text-amber-300 text-[10px] font-mono space-y-0.5 max-h-32 overflow-auto">
                {issues.map(issue => <li key={issue}>{issue}</li>)}
              </ul>
            )}
            <div className="flex-1 relative overflow-hidden">
              <AnimatePresence mode="wait">
                {generatedFiles.length > 0 ? (
                  <motion.div key={activeTab} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="absolute inset-0 p-6 overflow-auto font-mono text-sm text-[#abb2bf] leading-relaxed custom-scrollbar">
                    <div className="absolute top-4 right-4 z-10">
                      <button onClick={() => copyToClipboard(generatedFiles.find(f => f.path === activeTab)?.content || '', activeTab)} className="p-2 bg-white/10 hover:bg-white/20 rounded-lg transition-colors text-white" title="Copy to clipboard" aria-label="Copy to clipboard">
                        {copySuccess === activeTab ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
                      </button>
                    </div>
                    <CodeView path={activeTab} content={generatedFiles.find(f => f.path === activeTab)?.content || ''} />
                  </motion.div>
                ) : (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white/20 p-12 text-center">
                    <FileCode size={64} className="mb-4 opacity-10" />
                    <h3 className="font-serif italic text-xl mb-2">Ready to Build</h3>
                    <p className="text-sm max-w-xs">Pick a preset or import an existing config — the generated files update here in real time as you edit.</p>
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>

        </div>
      </main>

      <footer className="border-t border-[#141414] px-6 py-3 bg-white/50 backdrop-blur-sm sticky bottom-0 z-50">
        <p className="text-xs font-mono opacity-70 leading-relaxed text-center max-w-[96rem] mx-auto">
          Always review the generated files before deploying — this tool can make mistakes, and
          some option combinations may be incompatible with your project or Lagoon cluster.
        </p>
        <p className="text-xs font-mono opacity-70 leading-relaxed text-center max-w-[96rem] mx-auto mt-1">
          Made with ❤️ by{' '}
          <a href="https://danlemon.com" target="_blank" rel="noopener noreferrer" className="underline hover:opacity-100">
            Dan Lemon
          </a>{' '}
          (dan2k3k4) ·{' '}
          <a href="https://github.com/dan2k3k4/lagoon-project-generator" target="_blank" rel="noopener noreferrer" className="underline hover:opacity-100">
            Source code
          </a>
        </p>
      </footer>

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .custom-scrollbar::-webkit-scrollbar { width: 8px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: rgba(255, 255, 255, 0.02); }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.1); border-radius: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.2); }
      `}</style>
    </div>
  );
}
