const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');

const cloudinaryCfg = require('../src/config/cloudinary');
const Category = require('../src/models/Category');
const Service = require('../src/models/Service');
const User = require('../src/models/User');
const { generateToken } = require('../src/utils/jwt');

// Stub Cloudinary BEFORE loading app/routes if needed (categoryService destructured at load, so stub via cloudinary.uploader too)
let uploadShouldFail = false;
const deletedPublicIds = [];
cloudinaryCfg.uploadImage = async (file, options) => {
  if (uploadShouldFail) throw new Error('Simulated Cloudinary outage');
  return {
    url: `https://res.cloudinary.com/demo/image/upload/v1/${options.folder}/icon_123.png`,
    public_id: `${options.folder}/icon_123`,
    storage: 'cloudinary'
  };
};
cloudinaryCfg.deleteAsset = async (publicId) => {
  deletedPublicIds.push(publicId);
};

const app = require('../src/app');

const uploadMultipart = async (port, path, { filename, mimeType, buffer, token }) => {
  const form = new FormData();
  if (buffer) {
    const blob = new Blob([buffer], { type: mimeType });
    form.append('icon', blob, filename);
  }
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form
  });
  const raw = await res.text();
  try {
    return { status: res.status, body: JSON.parse(raw) };
  } catch {
    return { status: res.status, body: raw };
  }
};

const requestJson = async (port, method, path, body, token) => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const raw = await res.text();
  try {
    return { status: res.status, body: JSON.parse(raw) };
  } catch {
    return { status: res.status, body: raw };
  }
};

const runTests = async () => {
  const adminUserId = new mongoose.Types.ObjectId().toString();
  const custUserId = new mongoose.Types.ObjectId().toString();
  const adminToken = generateToken({ userId: adminUserId, role: 'admin' });
  const custToken = generateToken({ userId: custUserId, role: 'customer' });

  const categories = new Map();

  User.findById = (id) => ({
    select: async () => {
      if (String(id) === adminUserId) return { _id: adminUserId, role: 'admin', isActive: true };
      if (String(id) === custUserId) return { _id: custUserId, role: 'customer', isActive: true };
      return null;
    }
  });

  Category.findOne = async (q) => {
    for (const c of categories.values()) {
      if (q.name && c.name === q.name && (!q._id?.$ne || String(c._id) !== String(q._id.$ne))) return c;
      if (q.slug && c.slug === q.slug && (!q._id?.$ne || String(c._id) !== String(q._id.$ne))) return c;
    }
    return null;
  };
  Category.create = async (doc) => {
    const id = new mongoose.Types.ObjectId().toString();
    const rec = {
      _id: id,
      ...doc,
      toObject() { return { ...this }; },
      save: async function () {
        categories.set(this._id, this);
        return this;
      }
    };
    categories.set(id, rec);
    return rec;
  };
  Category.findById = async (id) => categories.get(String(id)) || null;
  Category.countDocuments = async (q) => {
    let count = 0;
    for (const c of categories.values()) {
      if (q.iconPublicId && c.iconPublicId === q.iconPublicId) count++;
    }
    return count;
  };
  Category.findByIdAndDelete = async (id) => {
    const c = categories.get(String(id));
    categories.delete(String(id));
    return c;
  };
  Service.countDocuments = async () => 0;

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Unauthorized / non-admin cannot upload
    const unauthRes = await uploadMultipart(port, '/api/categories/admin/upload-icon', {
      filename: 'icon.png',
      mimeType: 'image/png',
      buffer: Buffer.from('pngdata')
    });
    assert.strictEqual(unauthRes.status, 401);

    const custRes = await uploadMultipart(port, '/api/categories/admin/upload-icon', {
      filename: 'icon.png',
      mimeType: 'image/png',
      buffer: Buffer.from('pngdata'),
      token: custToken
    });
    assert.strictEqual(custRes.status, 403);

    // 2. Invalid file format rejected
    const badMimeRes = await uploadMultipart(port, '/api/categories/admin/upload-icon', {
      filename: 'bad.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello'),
      token: adminToken
    });
    assert.strictEqual(badMimeRes.status, 400);

    // 3. File > 2 MB rejected
    const bigBuf = Buffer.alloc(2 * 1024 * 1024 + 100, 1);
    const bigRes = await uploadMultipart(port, '/api/categories/admin/upload-icon', {
      filename: 'huge.png',
      mimeType: 'image/png',
      buffer: bigBuf,
      token: adminToken
    });
    assert.strictEqual(bigRes.status, 400);

    // 4. Cloudinary outage handled gracefully (502)
    uploadShouldFail = true;
    const failRes = await uploadMultipart(port, '/api/categories/admin/upload-icon', {
      filename: 'icon.png',
      mimeType: 'image/png',
      buffer: Buffer.from('pngbytes'),
      token: adminToken
    });
    assert.strictEqual(failRes.status, 502);
    uploadShouldFail = false;

    // 5. Valid Admin upload succeeds into service-marketplace/category-icons
    const okRes = await uploadMultipart(port, '/api/categories/admin/upload-icon', {
      filename: 'plumber.webp',
      mimeType: 'image/webp',
      buffer: Buffer.from('webpbytes'),
      token: adminToken
    });
    assert.strictEqual(okRes.status, 200);
    assert.ok(okRes.body.data.iconImageUrl.includes('service-marketplace/category-icons'));
    assert.strictEqual(okRes.body.data.iconPublicId, 'service-marketplace/category-icons/icon_123');

    // 6. Base64 data URL rejected on create
    const base64Res = await requestJson(
      port,
      'POST',
      '/api/categories',
      { name: 'Bad Cat', iconImageUrl: 'data:image/png;base64,AAAA' },
      adminToken
    );
    assert.strictEqual(base64Res.status, 400);

    // 7. Create category with uploaded icon
    const createRes = await requestJson(
      port,
      'POST',
      '/api/categories',
      {
        name: 'Plumbing Test',
        icon: 'water-outline',
        iconImageUrl: okRes.body.data.iconImageUrl,
        iconPublicId: okRes.body.data.iconPublicId,
        showInQuickServices: true
      },
      adminToken
    );
    assert.strictEqual(createRes.status, 201);
    const cat1Id = createRes.body.data._id;

    // 8. Shared iconPublicId is NOT deleted when a second category also uses it
    const createRes2 = await requestJson(
      port,
      'POST',
      '/api/categories',
      {
        name: 'Plumbing Test 2',
        icon: 'water-outline',
        iconImageUrl: okRes.body.data.iconImageUrl,
        iconPublicId: okRes.body.data.iconPublicId
      },
      adminToken
    );
    assert.strictEqual(createRes2.status, 201);
    const cat2Id = createRes2.body.data._id;

    // Remove icon from cat1 -> shared publicId still referenced by cat2, so NOT deleted
    const removeRes1 = await requestJson(
      port,
      'PUT',
      `/api/categories/${cat1Id}`,
      { iconImageUrl: null, iconPublicId: null },
      adminToken
    );
    assert.strictEqual(removeRes1.status, 200);
    assert.strictEqual(removeRes1.body.data.iconImageUrl, null);
    assert.strictEqual(deletedPublicIds.length, 0);

    // 9. Replace icon on cat2 -> old publicId is now unused, so it IS cleaned up
    const replaceRes = await requestJson(
      port,
      'PUT',
      `/api/categories/${cat2Id}`,
      {
        iconImageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/service-marketplace/category-icons/icon_new.png',
        iconPublicId: 'service-marketplace/category-icons/icon_new'
      },
      adminToken
    );
    assert.strictEqual(replaceRes.status, 200);
    assert.deepStrictEqual(deletedPublicIds, ['service-marketplace/category-icons/icon_123']);

    // 10. Delete cat2 -> cleans up icon_new
    const delRes = await requestJson(port, 'DELETE', `/api/categories/${cat2Id}`, undefined, adminToken);
    assert.strictEqual(delRes.status, 200);
    assert.ok(deletedPublicIds.includes('service-marketplace/category-icons/icon_new'));

    console.log('ALL CATEGORY ICON UPLOAD TESTS PASSED (10/10 scenarios verified)');
  } finally {
    server.close();
  }
};

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
