import { z } from 'zod';

// Full lagoon.type list from https://docs.lagoon.sh/concepts-advanced/service-types/
export const SERVICE_TYPES = [
  'basic',
  'basic-persistent',
  'basic-single',
  'cli',
  'cli-persistent',
  'elasticsearch',
  'mariadb',
  'mariadb-single',
  'mariadb-dbaas',
  'mongodb',
  'mongodb-single',
  'mongodb-dbaas',
  'nginx',
  'nginx-php',
  'nginx-php-persistent',
  'node',
  'node-persistent',
  'opensearch',
  'postgres',
  'postgres-single',
  'postgres-dbaas',
  'python',
  'python-persistent',
  'rabbitmq',
  'redis',
  'redis-persistent',
  'solr',
  'valkey',
  'valkey-persistent',
  'varnish',
  'varnish-persistent',
  'worker',
  'worker-persistent',
  'external',
  'none',
] as const;

// Lagoon project / service names end up in Kubernetes object names (DNS-1123 labels)
const dnsName = (what: string) => z.string()
  .min(1, `${what} is required`)
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/, `${what}: lowercase letters, digits and hyphens only`);

export const ServiceTypeSchema = z.enum(SERVICE_TYPES);
export type ServiceType = z.infer<typeof ServiceTypeSchema>;

export const LagoonTaskSchema = z.object({
  name: z.string().min(1, 'Task name is required'),
  command: z.string().min(1, 'Command is required'),
  service: z.string().min(1, 'Service is required'),
  container: z.string().optional(),
  shell: z.string().optional(),
  when: z.string().optional(),
  // tasks run in ascending weight order; '' = 0
  weight: z.string().regex(/^-?\d*$/, 'Weight must be an integer').optional(),
});
export type LagoonTask = z.infer<typeof LagoonTaskSchema>;

export const LagoonCronjobSchema = z.object({
  name: z.string().min(1, 'Cronjob name is required'),
  schedule: z.string().min(1, 'Schedule is required'),
  command: z.string().min(1, 'Command is required'),
  service: z.string().min(1, 'Service is required'),
  // '' = Lagoon decides (in-pod when it runs every ≤30 minutes)
  inPod: z.enum(['', 'true', 'false']).default(''),
  // Go duration, Lagoon default 4h, max 24h
  timeout: z.string().regex(/^(\d+h)?(\d+m)?(\d+s)?$/, 'Timeout like 30m, 2h, 1h30m').optional(),
});
export type LagoonCronjob = z.infer<typeof LagoonCronjobSchema>;

export const PathRouteSchema = z.object({
  toService: z.string().min(1),
  path: z.string().startsWith('/', 'Path must start with /'),
});

export const LagoonRouteSchema = z.object({
  service: z.string().min(1),
  domain: z.string().min(1, 'Domain is required'),
  tlsAcme: z.boolean().default(true),
  insecure: z.enum(['Redirect', 'Allow']).default('Redirect'),
  hstsEnabled: z.boolean().default(false),
  hstsMaxAge: z.coerce.number().default(31536000),
  hstsIncludeSubdomains: z.boolean().default(false),
  hstsPreload: z.boolean().default(false),
  monitoringPath: z.string().optional(),
  // one "key: value" ingress annotation per line
  annotations: z.string().optional(),
  alternativeNames: z.string().optional(), // comma separated
  wildcard: z.boolean().default(false),
  // wildcard routes also serve the bare domain unless this is off
  wildcardApex: z.boolean().default(true),
  ingressClass: z.string().optional(),
  pathRoutes: z.array(PathRouteSchema).default([]),
  // idling.amazee.io/disable-request-verification: skip the bot check when waking an idled environment
  disableRequestVerification: z.boolean().default(false),
});
export type LagoonRoute = z.infer<typeof LagoonRouteSchema>;

export const AutogeneratePathRouteSchema = PathRouteSchema.extend({ fromService: z.string().min(1) });

// network-policies: let other projects / organizations on the same cluster reach a service
export const NetworkPolicySchema = z.object({
  service: z.string().min(1),
  sameOrganization: z.boolean().default(false), // organizations: [{ name: self }]
  organizations: z.string().optional(), // comma separated
  projects: z.string().optional(), // comma separated
});
export type NetworkPolicy = z.infer<typeof NetworkPolicySchema>;

export const LagoonEnvironmentSchema = z.object({
  name: z.string().min(1, 'Environment name is required'),
  // '' = inherit global setting
  autogenerateRoutes: z.enum(['', 'true', 'false']).default(''),
  cronjobs: z.array(LagoonCronjobSchema).default([]),
  routes: z.array(LagoonRouteSchema).default([]),
  // replaces the global routes.autogenerate.pathRoutes for this environment when non-empty
  autogeneratePathRoutes: z.array(AutogeneratePathRouteSchema).default([]),
  // per-environment lagoon.type overrides
  types: z.array(z.object({ service: z.string().min(1), type: ServiceTypeSchema })).default([]),
  // per-environment image / dockerfile overrides
  overrides: z.array(z.object({
    service: z.string().min(1),
    image: z.string().optional(),
    dockerfile: z.string().optional(),
  })).default([]),
});
export type LagoonEnvironment = z.infer<typeof LagoonEnvironmentSchema>;

export const LagoonServiceSchema = z.object({
  name: dnsName('Service name'),
  type: ServiceTypeSchema,
  image: z.string().optional(),
  // lagoon.persistent / .name / .size labels
  persistent: z.string().optional(),
  persistentName: z.string().optional(),
  persistentSize: z.string().optional(),
  // lagoon.name — group this service into another service's pod
  lagoonName: z.string().optional(),
  // lagoon.autogeneratedroute label; '' = default
  autogeneratedRoute: z.enum(['', 'true', 'false']).default(''),
  // lagoon.service.port label
  port: z.string().optional(),
  // one shell command per line, run in the generated Dockerfile
  buildSteps: z.string().optional(),
  // additional volumes: one "volume:/path" per line (lagoon.volumes.<volume>.path)
  volumes: z.string().optional(),
  // lagoon.external.service, only for type external
  external: z.object({
    name: z.string().optional(),
    project: z.string().optional(),
    environment: z.string().optional(),
    domain: z.string().optional(),
  }).optional(),
});
export type LagoonService = z.infer<typeof LagoonServiceSchema>;

export const ContainerRegistrySchema = z.object({
  name: z.string().min(1, 'Registry name is required'),
  url: z.string().optional(),
  username: z.string().optional(),
});
export type ContainerRegistry = z.infer<typeof ContainerRegistrySchema>;

export const VolumeSchema = z.object({
  name: dnsName('Volume name'),
  size: z.string().regex(/^(\d+(Mi|Gi|Ti))?$/, 'Size like 5Gi').optional(), // '' = 5Gi
  backup: z.boolean().default(true),
});
export type LagoonVolume = z.infer<typeof VolumeSchema>;

export const LagoonProjectSchema = z.object({
  projectName: dnsName('Project name'),
  // environment_variables.git_sha
  gitSha: z.boolean().default(false),
  // routes.autogenerate
  autogenerateEnabled: z.boolean().default(true),
  autogenerateInsecure: z.enum(['Redirect', 'Allow']).default('Redirect'),
  autogeneratePrefixes: z.string().optional(), // comma separated
  autogenerateAllowPullrequests: z.boolean().default(true),
  autogenerateTlsAcme: z.boolean().default(true),
  autogenerateIngressClass: z.string().optional(),
  autogeneratePathRoutes: z.array(AutogeneratePathRouteSchema).default([]),
  autogenerateDisableRequestVerification: z.boolean().default(false),
  // production_routes: routes that follow the active / standby environment
  productionRoutes: z.object({
    active: z.array(LagoonRouteSchema).default([]),
    standby: z.array(LagoonRouteSchema).default([]),
  }).default({ active: [], standby: [] }),
  // backup-schedule / backup-retention (production)
  backupsEnabled: z.boolean().default(false),
  backupSchedule: z.string().default('M H(22-2) * * *'),
  backupRetention: z.object({
    hourly: z.coerce.number().default(0),
    daily: z.coerce.number().default(7),
    weekly: z.coerce.number().default(6),
    monthly: z.coerce.number().default(0),
  }).default({ hourly: 0, daily: 7, weekly: 6, monthly: 0 }),
  containerRegistries: z.array(ContainerRegistrySchema).default([]),
  networkPolicies: z.array(NetworkPolicySchema).default([]),
  services: z.array(LagoonServiceSchema).min(1, 'At least one service is required'),
  // top-level docker-compose volumes with lagoon.type: persistent
  volumes: z.array(VolumeSchema).default([]),
  tasks: z.object({
    preRollout: z.array(LagoonTaskSchema).default([]),
    postRollout: z.array(LagoonTaskSchema).default([]),
  }).default({ preRollout: [], postRollout: [] }),
  environments: z.array(LagoonEnvironmentSchema).default([]),
}).superRefine(crossCheck);
export type LagoonProject = z.infer<typeof LagoonProjectSchema>;
// form values before zod applies defaults/coercion
export type LagoonProjectInput = z.input<typeof LagoonProjectSchema>;

export interface GeneratedFile {
  name: string;
  content: string;
  path: string;
}

export interface LagoonExample {
  name: string;
  description: string;
  html_url: string;
}

// types that may mount additional volumes (build-deploy-tool AllowAdditionalVolumes)
export const VOLUME_TYPES: readonly ServiceType[] = [
  'basic', 'basic-persistent', 'cli', 'cli-persistent', 'nginx', 'nginx-php', 'nginx-php-persistent',
  'node', 'node-persistent', 'python', 'python-persistent', 'worker', 'worker-persistent',
];
export const MAX_VOLUMES = 6;

export const volumeMounts = (s?: string) => (s ?? '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const idx = l.indexOf(':');
  return { volume: l.slice(0, idx).trim(), path: l.slice(idx + 1).trim() };
});

// rules that span fields: unique names, references to existing services/volumes, Lagoon build errors
function crossCheck(p: any, ctx: z.RefinementCtx) {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  const dupes = (items: { name: string }[], path: string, what: string) => {
    const seen = new Set<string>();
    items.forEach((it, i) => {
      if (seen.has(it.name)) issue([path, i, 'name'], `Duplicate ${what} "${it.name}"`);
      seen.add(it.name);
    });
  };
  dupes(p.services, 'services', 'service');
  dupes(p.environments, 'environments', 'environment');
  dupes(p.volumes, 'volumes', 'volume');

  const services = new Set<string>(p.services.map((s: any) => s.name));
  const ref = (path: (string | number)[], name: string) => {
    if (name && !services.has(name)) issue(path, `Unknown service "${name}"`);
  };
  (['preRollout', 'postRollout'] as const).forEach(kind =>
    p.tasks[kind].forEach((t: any, i: number) => ref(['tasks', kind, i, 'service'], t.service)));
  const autoPathRefs = (routes: any[], path: (string | number)[]) => routes.forEach((r, i) => {
    ref([...path, i, 'fromService'], r.fromService);
    ref([...path, i, 'toService'], r.toService);
  });
  const routeRefs = (routes: any[], base: (string | number)[]) => routes.forEach((r, i) => {
    const path = [...base, i];
    ref([...path, 'service'], r.service);
    r.pathRoutes.forEach((pr: any, j: number) => ref([...path, 'pathRoutes', j, 'toService'], pr.toService));
    // build-deploy-tool rejects these combinations
    if (r.wildcard && r.tlsAcme) issue([...path, 'wildcard'], 'Wildcard routes need TLS (Let\'s Encrypt) off');
    if (r.wildcard && (r.alternativeNames ?? '').trim()) issue([...path, 'wildcard'], 'Wildcard routes can\'t have alternative names');
  });
  autoPathRefs(p.autogeneratePathRoutes, ['autogeneratePathRoutes']);
  p.networkPolicies.forEach((np: any, i: number) => {
    ref(['networkPolicies', i, 'service'], np.service);
    if (!np.sameOrganization && !(np.organizations ?? '').trim() && !(np.projects ?? '').trim()) {
      issue(['networkPolicies', i, 'organizations'], 'Allow at least one organization or project');
    }
  });
  routeRefs(p.productionRoutes.active, ['productionRoutes', 'active']);
  routeRefs(p.productionRoutes.standby, ['productionRoutes', 'standby']);
  p.environments.forEach((env: any, e: number) => {
    env.cronjobs.forEach((c: any, i: number) => ref(['environments', e, 'cronjobs', i, 'service'], c.service));
    env.types.forEach((t: any, i: number) => ref(['environments', e, 'types', i, 'service'], t.service));
    env.overrides.forEach((o: any, i: number) => ref(['environments', e, 'overrides', i, 'service'], o.service));
    autoPathRefs(env.autogeneratePathRoutes, ['environments', e, 'autogeneratePathRoutes']);
    routeRefs(env.routes, ['environments', e, 'routes']);
  });

  if (p.volumes.length > MAX_VOLUMES) issue(['volumes'], `Lagoon allows at most ${MAX_VOLUMES} additional volumes`);
  const volumes = new Set<string>(p.volumes.map((v: any) => v.name));
  p.services.forEach((s: any, i: number) => {
    const mounts = volumeMounts(s.volumes);
    if (mounts.length > 0 && !VOLUME_TYPES.includes(s.type)) issue(['services', i, 'volumes'], `${s.type} services can't mount additional volumes`);
    mounts.forEach(m => {
      if (!volumes.has(m.volume)) issue(['services', i, 'volumes'], `Unknown volume "${m.volume}"`);
      if (!m.path.startsWith('/')) issue(['services', i, 'volumes'], `Mount "${m.volume}" needs an absolute path (volume:/path)`);
    });
    if (s.type === 'external' && !s.external?.name && !s.external?.domain) issue(['services', i, 'external'], 'External services need a service name or a domain');
  });
}

// rewrite "from:/path" mount lines to "to:/path" when a volume is renamed
export const renameVolumeMounts = (text: string | undefined, from: string, to: string) =>
  (text ?? '').split('\n').map(l => (l.trim().startsWith(`${from}:`) ? l.replace(`${from}:`, `${to}:`) : l)).join('\n');

// form paths whose value names the given service — rewritten when a service is renamed
const SERVICE_REF_KEYS = new Set(['service', 'fromService', 'toService', 'lagoonName', 'persistentName']);
export function serviceRefPaths(values: unknown, serviceName: string, path = ''): string[] {
  if (!values || typeof values !== 'object') return [];
  return Object.entries(values).flatMap(([k, v]) => {
    const p = path ? `${path}.${k}` : k;
    if (SERVICE_REF_KEYS.has(k) && v === serviceName) return [p];
    return serviceRefPaths(v, serviceName, p);
  });
}
