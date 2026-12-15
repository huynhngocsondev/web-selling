const admin = db.getSiblingDB('admin');
let initialized = false;
try {
  initialized = admin.runCommand({ replSetGetStatus: 1 }).ok === 1;
} catch (error) {
  if (error.code !== 94 && error.codeName !== 'NotYetInitialized') throw error;
}
if (!initialized) {
  const initiated = admin.runCommand({
    replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] },
  });
  if (!initiated.ok) throw new Error(`Replica set initialization failed (${initiated.codeName}).`);
}

for (let attempt = 0; attempt < 60; attempt += 1) {
  if (admin.runCommand({ hello: 1 }).isWritablePrimary) {
    const config = admin.runCommand({ replSetGetConfig: 1 });
    if (
      !config.ok ||
      config.config._id !== 'rs0' ||
      config.config.members.length !== 1 ||
      config.config.members[0].host !== 'mongo:27017'
    ) {
      throw new Error('Existing replica set configuration does not match this local Compose stack.');
    }
    print('MongoDB rs0 primary ready.');
    quit(0);
  }
  sleep(1000);
}
throw new Error('MongoDB rs0 did not elect a primary.');
