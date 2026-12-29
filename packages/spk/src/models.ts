// Synology models and the platform ("Package Arch") each belongs to, from
// https://kb.synology.com/en-global/DSM/tutorial/What_kind_of_CPU_does_my_NAS_have
// (page of 9 December 2026). People know the model of their NAS, not its
// platform, and "uname -m" is not enough: DSM accepts a package by platform.

import { familyOf, type Family } from './arch.ts';

const MODELS: Record<string, string> = {
  // x86_64
  apollolake: 'DS620slim DS1019+ DS918+ DS718+ DS418play DS218+',
  avoton: 'RS1219+ RS818+ RS818RP+ DS1817+ DS1517+ RS2416+ RS2416RP+ RS815+ RS815RP+ DS2415+ DS1815+ DS1515+ DS415+',
  braswell: 'DS916+ DS716+II DS716+ DS416play DS216+II DS216+',
  broadwell: 'FS3400 FS2017 RS3618xs RS18017xs+ RS4017xs+ RS3617xs+ RS3617RPxs DS3617xsII DS3617xs',
  broadwellnk: 'FS3600 FS1018 SA3600 SA3400 DS3622xs+ RS4021xs+ RS3621xs+ RS3621RPxs DS1621xs+ RS1619xs+ DS3018xs',
  broadwellnkv2: 'FS3410 SA3610 SA3410',
  broadwellntbap: 'SA3400D SA3200D',
  bromolow: 'RS3617xs RS18016xs+ RC18015xs+ DS3615xs RS3614xs+ RS3614xs RS3614RPxs RS10613xs+ RS3413xs+ RS3412xs RS3412RPxs DS3612xs RS3411xs RS3411RPxs DS3611xs',
  cedarview: 'RS2414+ RS2414RP+ RS814+ RS814RP+ DS2413+ DS1813+ DS1513+ DS713+ RS2212+ RS2212RP+ RS812+ RS812RP+ DS1812+ DS1512+ DS412+',
  denverton: 'DVA3221 RS820+ RS820RP+ DS2419+II DS2419+ DS1819+ DVA3219 RS2818RP+ RS2418+ RS2418RP+ DS1618+',
  epyc7002: 'SA6400',
  epyc7003: 'PAS7700 FS6420 RS11626xs+',
  geminilake: 'DS224+ DS423+ DVA1622 DS1520+ DS920+ DS720+ DS420+ DS220+',
  geminilakenk: 'FS200T DS425+ DS225+',
  grantley: 'FS3017',
  icelaked: 'PAS3600 FS3420 RS6426xs+ RS4826xs+ RS3626xs RS1626xs+',
  icelakedsofs: 'GS3400',
  purley: 'FS6400 HD6500',
  r1000: 'DS923+ DS723+ RS422+ DS1522+',
  r1000nk: 'DS725+ DS725neo+',
  v1000: 'FS2500 RS826+ RS826RP+ RS2423RP+ RS2423+ DS1823xs+ RS822+ RS822RP+ DS2422+ RS2821RP+ RS2421+ RS2421RP+ RS1221+ RS1221RP+ DS1821+ DS1621+',
  v1000nk: 'RS1226+ RS1226RP+ RS2825RP+ DS1825+ DS1825neo+ DS1525+ DS1525neo+ DS925+ DS925neo+ RS2423RP+II',
  // armv8
  armada37xx: 'DS120j DS119j',
  rtd1296: 'DS420j DS220j RS819 DS418 DS418j DS218 DS218play DS118',
  rtd1619b: 'DS124 DS423 DS223j DS223',
  // armv7
  alpine: 'DS1817 DS1517 DS2015xs DS1515 DS715',
  alpine4k: 'DS416 DS215+',
  armada370: 'DS216se DS115j RS214 DS414slim DS214se DS114 DS213j',
  armada375: 'DS215j DS115',
  armada38x: 'DS419slim DS218j RS217 RS816 DS416j DS416slim DS216 DS216j DS116',
  armadaxp: 'RS815 RS814 DS414 DS214+ DS214',
  comcerto2k: 'DS414j',
  monaco: 'DS216play',
  // i686
  evansport: 'DS415play DS214play',
  // No DSM 7 for these.
  '88f628x': 'DS413j DS213 DS213air RS812 RS212 DS212+ DS212 DS212j DS112+ DS112 DS112j RS411 DS411 DS411j DS411slim DS211+ DS211 DS211j DS111 DS410j DS210j DS110j',
  ppc853x: 'DS410 DS210+ DS110+',
  qoriq: 'DS413 DS213+',
  x86: 'DS712+ RS2211+ RS2211RP+ DS2411+ DS1511+ DS411+II DS411+ RS810+ RS810RP+ DS1010+ DS710+',
};

export interface Model {
  model: string;
  platform: string;
  /** null when the platform has no DSM 7, so nothing here fits it. */
  family: Family | null;
}

/** Every known model, sorted the way people read them (DS2 before DS10). */
export function knownModels(): Model[] {
  return Object.entries(MODELS)
    .flatMap(([platform, names]) => names.split(' ').map((model) => ({ model, platform, family: familyOf(platform) ?? null })))
    .sort((a, b) => a.model.localeCompare(b.model, 'en', { numeric: true }));
}
