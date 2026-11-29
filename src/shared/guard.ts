export interface BlockedService {
  name: string;
  hosts: string[];
}

export interface Blocklist {
  services: BlockedService[];
}

export interface GuardStatus {
  /** ready = the installed helper and list are the ones this Forty ships, and the sudoers rule exists */
  helper: 'missing' | 'outdated' | 'ready';
  /** partial = a Forty block exists in /etc/hosts but is damaged or holds another list */
  aiBlock: 'off' | 'on' | 'partial';
  /** internet is cut until this time (ISO), null when it is not cut */
  examUntil: string | null;
  services: string[];
}

export interface GuardOutcome {
  ok: boolean;
  message: string;
  status: GuardStatus;
}
