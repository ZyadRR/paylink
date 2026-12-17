import {
  SimulatedEmailProvider,
  SimulatedPushProvider,
  SimulatedSmsProvider,
} from './providers';

describe('simulated providers', () => {
  afterEach(() => {
    delete process.env.SMS_PROVIDER_MODE;
    delete process.env.EMAIL_PROVIDER_MODE;
    delete process.env.PUSH_PROVIDER_MODE;
  });

  it('succeeds by default', async () => {
    await expect(
      new SimulatedSmsProvider().send('+20100', 's', 'b'),
    ).resolves.toBeUndefined();
  });

  it('fails when its mode is set to down, independently per channel', async () => {
    process.env.SMS_PROVIDER_MODE = 'down';

    await expect(
      new SimulatedSmsProvider().send('+20100', 's', 'b'),
    ).rejects.toThrow('SMS provider unavailable');
    await expect(
      new SimulatedEmailProvider().send('a@b.c', 's', 'b'),
    ).resolves.toBeUndefined();
    await expect(
      new SimulatedPushProvider().send('user:1', 's', 'b'),
    ).resolves.toBeUndefined();
  });

  it('can take e-mail and push down as well', async () => {
    process.env.EMAIL_PROVIDER_MODE = 'DOWN';
    process.env.PUSH_PROVIDER_MODE = 'down';

    await expect(
      new SimulatedEmailProvider().send('a@b.c', 's', 'b'),
    ).rejects.toThrow('EMAIL provider unavailable');
    await expect(
      new SimulatedPushProvider().send('user:1', 's', 'b'),
    ).rejects.toThrow('PUSH provider unavailable');
  });
});
