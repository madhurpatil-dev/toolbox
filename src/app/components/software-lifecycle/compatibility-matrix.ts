export interface AngularCompatibilityRow {
  angular: string;
  node: string;
  typescript: string;
  rxjs: string;
}

export const ANGULAR_COMPATIBILITY_SOURCE = 'https://angular.dev/reference/versions';
export const ANGULAR_COMPATIBILITY_VERIFIED_AT = '2026-12-02';

export const ANGULAR_COMPATIBILITY: AngularCompatibilityRow[] = [
  {
    angular: '22.x',
    node: '^22.22.3 || ^24.15.0 || ^26.0.0',
    typescript: '>=6.0.0 <6.1.0',
    rxjs: '^6.5.3 || ^7.4.0',
  },
  {
    angular: '21.x',
    node: '^20.19.0 || ^22.12.0 || ^24.0.0',
    typescript: '>=5.9.0 <6.0.0',
    rxjs: '^6.5.3 || ^7.4.0',
  },
  {
    angular: '20.2.x–20.3.x',
    node: '^20.19.0 || ^22.12.0 || ^24.0.0',
    typescript: '>=5.8.0 <6.0.0',
    rxjs: '^6.5.3 || ^7.4.0',
  },
  {
    angular: '20.0.x–20.1.x',
    node: '^20.19.0 || ^22.12.0 || ^24.0.0',
    typescript: '>=5.8.0 <5.9.0',
    rxjs: '^6.5.3 || ^7.4.0',
  },
];
