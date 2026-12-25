import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

vi.mock('@/lib/session', () => ({ getSessionUser: vi.fn().mockResolvedValue({ id: 'owner', role: 'admin' }), isCliente: () => false }));
vi.mock('@/lib/project-context', () => ({ getCurrentProject: vi.fn().mockResolvedValue({ id: 'project', name: 'Mundi Móveis', imageSet: 'moveis' }) }));
vi.mock('@/lib/auth-token', () => ({ signToken: vi.fn().mockResolvedValue('project.token') }));
import { GET } from '@/app/api/images/robot-launcher/route';
import { buildLauncherMac } from '@/lib/robot-launcher';

describe('download do robô para Mac', () => {
  it('o ZIP traz o iniciar.command executável com o token do projeto embutido', async () => {
    vi.stubEnv('APP_BASE_URL', 'http://localhost:3001');
    try {
      const response = await GET(new Request("http://localhost/api/images/robot-launcher"));
      const zip = await JSZip.loadAsync(await response.arrayBuffer());
      const file = zip.file('iniciar.command');
      expect(file).not.toBeNull();
      const body = await file!.async('string');
      expect(body).toContain('http://localhost:3001');
      expect(body).toContain('project.token');
      expect(Number(file!.unixPermissions) & 0o111).toBe(0o111);
      expect(zip.file('scripts/furniture-image-set.mjs')).not.toBeNull();
      const readme = await zip.file('LEIA-ME-MAC.txt')!.async('string');
      expect(readme).toContain('iniciar.command');
      expect(readme).toContain('seis imagens de Móveis');
      expect(readme).toContain('contas.truthcommerce@gmail.com');
    } finally { vi.unstubAllEnvs(); }
  });

  it('duplo-clique transmite token e origem ao robô sem consultar tokens externos ou pedir entrada', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "robô Móveis d'água "));
    try {
      fs.mkdirSync(path.join(root, 'scripts'));
      fs.writeFileSync(path.join(root, 'scripts/codex-image-robot.mjs'), `console.log(JSON.stringify({base:process.env.ROBOT_BASE_URL,token:process.env.ROBOT_TOKEN,args:process.argv.slice(2),cwd:process.cwd()}));`);
      fs.copyFileSync(path.resolve('scripts/abrir-robo.mjs'), path.join(root,'scripts/abrir-robo.mjs'));
      const launcher = path.join(root, 'iniciar.command');
      const token = "literal'$(echo errado).token";
      fs.writeFileSync(launcher, buildLauncherMac({ baseUrl: 'http://localhost:3001', token }));
      const result = execFileSync('/bin/bash', [launcher, '--dry'], { cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, AUTOMATRUTH_NO_PAUSE: '1' }, input: '' });
      const actual = JSON.parse(result.split('\n').find(line => line.startsWith('{'))!);
      expect(actual).toMatchObject({ base: 'http://localhost:3001', token, cwd: fs.realpathSync(root) });
      expect(actual.args).toEqual(['--roles', 'photographic', '--dry']);
      expect(result).not.toContain('Cole o token');
      const normal = execFileSync('/bin/bash', [launcher], { cwd: os.tmpdir(), encoding: 'utf8', env: { ...process.env, AUTOMATRUTH_NO_PAUSE: '1' }, input: '' });
      expect(JSON.parse(normal.split('\n').find(line => line.startsWith('{'))!).args).toEqual(['--roles', 'photographic', '--watch']);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
