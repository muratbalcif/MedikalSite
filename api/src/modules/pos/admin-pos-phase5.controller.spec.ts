import { ForbiddenException } from '@nestjs/common';
import { AdminPosPhase5Controller } from './admin-pos-phase5.controller';

describe('POS reports access', () => {
  const reports = {
    summary: jest.fn().mockResolvedValue({}),
    xReport: jest.fn().mockResolvedValue({}),
    exportCsv: jest.fn().mockResolvedValue('csv'),
  };
  const controller = new AdminPosPhase5Controller(
    reports as never,
    {} as never,
  );
  const query = { from: '2027-01-01', to: '2027-01-02' };
  const res = { setHeader: jest.fn(), send: jest.fn() };
  const calls = (roles: string[], permissions: string[]) => {
    const request = { user: { id: 'u', roles, permissions } } as never;
    return [
      async () => controller.summary(request, query),
      async () => controller.xReport(request, {}),
      async () => controller.exportCsv(request, query, res as never),
    ];
  };

  it('refuses a cashier on every report', async () => {
    for (const call of calls(['POS_CASHIER'], ['pos.read', 'pos.sell'])) {
      await expect(call()).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(reports.summary).not.toHaveBeenCalled();
  });

  it('answers a manager and SUPER_ADMIN', async () => {
    for (const call of [
      ...calls(['POS_CASHIER'], ['pos.read', 'pos.register']),
      ...calls(['SUPER_ADMIN'], []),
    ]) {
      await expect(call()).resolves.not.toThrow();
    }
    expect(reports.summary).toHaveBeenCalledTimes(2);
  });
});
