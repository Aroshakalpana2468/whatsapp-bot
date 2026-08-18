const mongoose = require('mongoose');
const { BufferJSON, initAuthCreds } = require('@whiskeysockets/baileys');

const authSchema = new mongoose.Schema({
    id: { type: String, required: true, unique: true },
    data: { type: String, required: true }
});

const AuthModel = mongoose.model('AuthSession', authSchema);

async function useMongoDBAuthState(collectionName = 'default') {
    const readData = async (id) => {
        try {
            const doc = await AuthModel.findOne({ id: `${collectionName}_${id}` });
            return doc ? JSON.parse(doc.data, BufferJSON.reviver) : null;
        } catch {
            return null;
        }
    };

    const writeData = async (id, data) => {
        try {
            const value = JSON.stringify(data, BufferJSON.replacer);
            await AuthModel.updateOne(
                { id: `${collectionName}_${id}` },
                { data: value },
                { upsert: true }
            );
        } catch (err) {
            console.error('Mongo Auth Save Error:', err);
        }
    };

    const creds = (await readData('creds')) || initAuthCreds();

    return {
        state: {
            creds,
            keys: {
                get: async (type, ids) => {
                    const data = {};
                    await Promise.all(
                        ids.map(async (id) => {
                            let value = await readData(`${type}-${id}`);
                            if (type === 'app-state-sync-key' && value) {
                                value = BufferJSON.reviver(value);
                            }
                            data[id] = value;
                        })
                    );
                    return data;
                },
                set: async (data) => {
                    const tasks = [];
                    for (const category in data) {
                        for (const id in data[category]) {
                            const value = data[category][id];
                            const key = `${category}-${id}`;
                            tasks.push(value ? writeData(key, value) : AuthModel.deleteOne({ id: `${collectionName}_${key}` }));
                        }
                    }
                    await Promise.all(tasks);
                }
            }
        },
        saveCreds: () => writeData('creds', creds)
    };
}

module.exports = { useMongoDBAuthState };
