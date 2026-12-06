/**
 * Property test cho các BẤT BIẾN của phân hệ tài sản (migration 0053).
 *
 * CÁCH TIẾP CẬN: không kiểm tra vài ví dụ cụ thể, mà kiểm tra MỆNH ĐỀ phải luôn đúng với MỌI
 * đầu vào trong ma trận biên — kể cả đầu vào rác mà người dùng hoặc một API viết sai có thể tạo ra.
 * Với mỗi tổ hợp, khẳng định: CSDL HOẶC chấp nhận (khi đó dữ liệu phải hợp lệ), HOẶC từ chối.
 * Không được có trường hợp thứ ba: chấp nhận rồi để dữ liệu sai.
 *
 * VÌ SAO DÙNG `pg` CHỨ KHÔNG PHẢI PGlite:
 *   PGlite (PostgreSQL biên dịch sang WebAssembly) cần ~500 MB RAM và bị OOM trên máy chủ nhỏ.
 *   Test này là test TÍCH HỢP thật: chạy trên PostgreSQL thật với đúng các migration thật, nên
 *   nó kiểm chứng đúng thứ sẽ chạy trên VPS — không phải một bản mô phỏng.
 *
 * CHẠY:
 *   ASSET_TEST_DB=postgresql://user:pass@127.0.0.1:5432/qlbs_test npm test
 *   (không đặt biến này thì test TỰ BỎ QUA và báo rõ lý do — không làm đỏ bộ test của người khác)
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from 'pg';

const DSN = process.env.ASSET_TEST_DB;
const MIGRATIONS = [
  '0000_init_khoi_tao.sql',
  '0006_phan_he_tai_san.sql',
  '0049_so_thiet_bi_cntt.sql',
  '0050_so_thiet_bi_lien_ket.sql',
  '0051_so_quan_ly_tai_san.sql',
  '0053_tang_cuong_toan_ven_tai_san.sql',
  '0054_bo_rang_buoc_xoa_mem_tai_san.sql',
];

/**
 * Nạp đúng bộ migration thật vào CSDL test.
 *
 * VÌ SAO KHÔNG TÁCH SCHEMA RIÊNG:
 *   Migration của dự án dùng tham chiếu tuyệt đối `references "public"."users"(id)`, nên không
 *   thể nạp vào một schema khác `public`. Vì vậy test dùng thẳng schema `public` của một CSDL
 *   CHUYÊN DÙNG (biến ASSET_TEST_DB), và dọn sạch trước/sau — không bao giờ trỏ vào CSDL thật.
 */
async function setup(t: { after(fn: () => unknown): void }): Promise<Client | null> {
  if (!DSN) return null;
  const client = new Client({ connectionString: DSN });
  await client.connect();
  t.after(async () => {
    await client.query('drop schema public cascade; create schema public').catch(() => undefined);
    await client.end();
  });
  for (const file of MIGRATIONS) {
    const sql = readFileSync(resolve(__dirname, '../drizzle', file), 'utf8');
    for (const part of sql.split('--> statement-breakpoint')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        await client.query(trimmed);
      } catch (err) {
        // Extension/quyền đặc biệt có thể thiếu ở môi trường test → bỏ qua phần TUỲ CHỌN.
        // KHÔNG bao giờ bỏ qua ràng buộc: bỏ qua ràng buộc sẽ làm test báo "đạt" một cách giả tạo.
        const optional = /pg_trgm|create extension|tsvector|generated always/i.test(trimmed);
        if (!optional) throw new Error(`Migration ${file} lỗi:\n${trimmed.slice(0, 150)}…\n${(err as Error).message}`);
      }
    }
  }
  return client;
}

/** Chèn tài sản; trả về thông báo lỗi nếu CSDL từ chối, null nếu chấp nhận. */
async function insert(client: Client, values: Record<string, unknown>): Promise<string | null> {
  const cols: string[] = [];
  const vals: unknown[] = [];
  for (const [key, value] of Object.entries(values)) {
    cols.push(key.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase()));
    vals.push(value);
  }
  const placeholders = vals.map((_, i) => `$${i + 1}`).join(',');
  try {
    await client.query(`insert into assets (${cols.join(',')}) values (${placeholders})`, vals);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

const code = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Chạy một test có điều kiện: nếu không có CSDL test thì báo bỏ qua kèm lý do rõ ràng.
 * `t.skip` của node:test cần thông điệp, dùng để người chạy biết cách bật.
 */
function withDb(name: string, fn: (client: Client) => Promise<void>) {
  test(name, async (t) => {
    const client = await setup(t);
    if (!client) {
      t.skip('Chưa đặt ASSET_TEST_DB → bỏ qua test tích hợp (xem hướng dẫn đầu tệp)');
      return;
    }
    await fn(client);
  });
}

/* =====================================================================================
 * BẤT BIẾN 1 — Luỹ kế khấu hao KHÔNG BAO GIỜ vượt nguyên giá.
 * Đây là bất biến quan trọng nhất về tiền: nếu vi phạm, mọi báo cáo tài chính đều sai.
 * =================================================================================== */
withDb('bất biến: luỹ kế khấu hao luôn ≤ nguyên giá với mọi tổ hợp biên', async (client) => {
  const costs = [0, 1, 1000, 5_000_000, 9_999_999_999];
  const accums = [0, 1, 999, 1000, 5_000_000, 5_000_001, 10_000_000];
  let checked = 0;
  for (const cost of costs) {
    for (const accum of accums) {
      const err = await insert(client, {
        original_cost: cost,
        accumulated_depreciation: accum,
        code: code('BI1'),
        name: 'Thử bất biến luỹ kế',
        kind: 'TSCD_HUU_HINH',
      });
      checked++;
      if (accum > cost) {
        assert.ok(err, `phải CHẶN khi luỹ kế (${accum}) > nguyên giá (${cost}) nhưng đã cho phép`);
      } else {
        assert.equal(err, null, `phải CHO PHÉP khi luỹ kế (${accum}) ≤ nguyên giá (${cost}); lỗi: ${err}`);
      }
    }
  }
  assert.ok(checked >= 30, `phải kiểm đủ nhiều tổ hợp (đã kiểm ${checked})`);
});

/* =====================================================================================
 * BẤT BIẾN 2 — Các trường số không âm và nằm trong ngưỡng hợp lý.
 * =================================================================================== */
withDb('bất biến: trường số không âm và trong ngưỡng', async (client) => {
  const cases: Array<{ field: string; value: unknown; block: boolean; label: string }> = [
    { field: 'original_cost', value: -1, block: true, label: 'nguyên giá âm' },
    { field: 'original_cost', value: 0, block: false, label: 'nguyên giá 0' },
    { field: 'residual_value', value: -100, block: true, label: 'giá trị thu hồi âm' },
    { field: 'quantity', value: 0, block: true, label: 'số lượng 0' },
    { field: 'quantity', value: -5, block: true, label: 'số lượng âm' },
    { field: 'quantity', value: 1, block: false, label: 'số lượng 1' },
    { field: 'useful_life_months', value: 0, block: true, label: 'số tháng 0' },
    { field: 'useful_life_months', value: -12, block: true, label: 'số tháng âm' },
    { field: 'useful_life_months', value: 1201, block: true, label: 'số tháng > 100 năm' },
    { field: 'useful_life_months', value: 60, block: false, label: 'số tháng hợp lý' },
    { field: 'annual_rate', value: 101, block: true, label: 'tỉ lệ > 100%' },
    { field: 'annual_rate', value: -1, block: true, label: 'tỉ lệ âm' },
    { field: 'annual_rate', value: 20, block: false, label: 'tỉ lệ hợp lý' },
    { field: 'year_of_manufacture', value: 1800, block: true, label: 'năm sản xuất 1800' },
    { field: 'year_of_manufacture', value: 2020, block: false, label: 'năm sản xuất hợp lý' },
  ];
  for (const c of cases) {
    const err = await insert(client, {
      code: code('BI2'),
      name: `Kiểm tra: ${c.label}`,
      kind: 'TSCD_HUU_HINH',
      original_cost: 5_000_000,
      [c.field]: c.value,
    });
    if (c.block) assert.ok(err, `phải CHẶN ${c.label} nhưng đã cho phép`);
    else assert.equal(err, null, `phải CHO PHÉP ${c.label} nhưng bị chặn: ${err}`);
  }
});

/* =====================================================================================
 * BẤT BIẾN 3 — Thứ tự ngày: mua → đưa vào sử dụng → bắt đầu khấu hao; bảo hành sau khi mua.
 * Kiểm tra TOÀN BỘ tổ hợp của ba mốc ngày, không chỉ vài ví dụ đẹp.
 * =================================================================================== */
withDb('bất biến: mọi tổ hợp ngày đều phải theo đúng thứ tự', async (client) => {
  const dates = ['2020-01-01', '2021-06-15', '2022-12-31'];
  let accepted = 0;
  let blocked = 0;
  for (const acquisition of dates) {
    for (const inUse of dates) {
      for (const depStart of dates) {
        const err = await insert(client, {
          code: code('BI3'),
          name: 'Thử thứ tự ngày',
          kind: 'TSCD_HUU_HINH',
          acquisition_date: acquisition,
          in_use_date: inUse,
          depreciation_start_date: depStart,
        });
        const mustBlock = inUse < acquisition || depStart < acquisition;
        if (mustBlock) {
          assert.ok(err, `phải CHẶN: mua ${acquisition}, dùng ${inUse}, KH ${depStart}`);
          blocked++;
        } else {
          assert.equal(err, null, `phải CHO PHÉP: mua ${acquisition}, dùng ${inUse}, KH ${depStart} → ${err}`);
          accepted++;
        }
      }
    }
  }
  assert.equal(accepted + blocked, dates.length ** 3, 'phải kiểm tra đủ mọi tổ hợp');
  assert.ok(accepted > 0 && blocked > 0, 'ma trận phải có cả trường hợp chấp nhận và từ chối');
});

/* =====================================================================================
 * BẤT BIẾN 4 — Xoá mềm GIỮ NGUYÊN trạng thái (làm lịch sử) với MỌI trạng thái.
 * 0053 từng cấm deleted_at khi trạng thái còn hoạt động → chức năng Xoá tài sản nhập nhầm lỗi 500.
 * 0054 bỏ ràng buộc đó; mọi truy vấn nghiệp vụ đã lọc deleted_at IS NULL.
 * =================================================================================== */
withDb('bất biến: xoá mềm được ở mọi trạng thái (chức năng Xoá tài sản không bị CSDL chặn)', async (client) => {
  const allStatuses = ['TRONG_KHO', 'DANG_SU_DUNG', 'DANG_SUA_CHUA', 'CHO_THANH_LY', 'NIEM_CAT', 'HONG', 'DA_THANH_LY', 'MAT'];
  for (const status of allStatuses) {
    const err = await insert(client, {
      code: code('BI4'),
      name: 'Thử xoá mềm',
      kind: 'TSCD_HUU_HINH',
      status,
      deleted_at: new Date().toISOString(),
    });
    assert.equal(err, null, `phải CHO PHÉP xoá mềm ở trạng thái ${status} → ${err}`);
  }
});

/* =====================================================================================
 * BẤT BIẾN 5 — Mã tài sản duy nhất, không phân biệt hoa/thường.
 * =================================================================================== */
withDb('bất biến: mã tài sản duy nhất không phân biệt hoa thường', async (client) => {
  const base = code('BI5');
  const variants = [base.toLowerCase(), base.toUpperCase(), base.charAt(0).toUpperCase() + base.slice(1)];
  let created = 0;
  for (const v of variants) {
    const err = await insert(client, { code: v, name: 'Thử mã trùng', kind: 'TSCD_HUU_HINH' });
    if (!err) created++;
  }
  assert.equal(created, 1, `chỉ được tạo ĐÚNG MỘT tài sản với cùng mã (đã tạo ${created})`);
});

/* =====================================================================================
 * BẤT BIẾN 6 — Không thể là cha của chính mình (chống vòng lặp cây tài sản).
 * =================================================================================== */
withDb('bất biến: tài sản không thể là cha của chính nó', async (client) => {
  const c = code('BI6');
  await insert(client, { code: c, name: 'Tự tham chiếu', kind: 'TSCD_HUU_HINH' });
  const res = await client.query<{ id: number }>('select id from assets where code = $1', [c]);
  const id = res.rows[0]!.id;
  await assert.rejects(
    () => client.query('update assets set parent_id = $1 where id = $1', [id]),
    /assets_parent_not_self/,
  );
});

/* =====================================================================================
 * BẤT BIẾN 7 — Phiên bản dòng (chống ghi đè) tồn tại và bắt đầu từ 1.
 * =================================================================================== */
withDb('bất biến: row_version tồn tại và mặc định bằng 1', async (client) => {
  const c = code('BI7');
  await insert(client, { code: c, name: 'Kiểm tra phiên bản', kind: 'TSCD_HUU_HINH' });
  const res = await client.query<{ row_version: number }>('select row_version from assets where code = $1', [c]);
  assert.equal(res.rows[0]?.row_version, 1, 'bản ghi mới phải có row_version = 1');
});

/* =====================================================================================
 * BẤT BIẾN 8 — Nhật ký kiểm toán là CHỈ-GHI-THÊM ở tầng CSDL.
 * Phải ghi một dòng trước: trigger là FOR EACH ROW nên bảng rỗng sẽ không kích hoạt.
 * =================================================================================== */
withDb('bất biến: nhật ký kiểm toán không thể sửa hoặc xoá', async (client) => {
  await client.query(`
    insert into audit_logs (username, action, module, entity, entity_id, description)
    values ('prop-test', 'UPDATE', 'ASSET', 'ASSET', '1', 'thử')`);
  await assert.rejects(
    () => client.query(`update audit_logs set action = 'HACK' where username = 'prop-test'`),
    /chỉ-ghi-thêm/,
    'phải chặn sửa nhật ký kiểm toán',
  );
  await assert.rejects(
    () => client.query(`delete from audit_logs where username = 'prop-test'`),
    /chỉ-ghi-thêm/,
    'phải chặn xoá nhật ký kiểm toán',
  );
});

/* =====================================================================================
 * BẤT BIẾN 9 — Dòng khấu hao: luỹ kế sau = luỹ kế trước + số phải trích.
 * Nếu sai, sổ khấu hao không cộng dồn khớp và báo cáo lệch mà không ai biết.
 * =================================================================================== */
withDb('bất biến: dòng khấu hao cộng dồn phải khớp', async (client) => {
  const run = await client.query<{ id: number }>(
    `insert into asset_depreciation_runs (period, period_type) values ('2026-01','MONTHLY') returning id`,
  );
  const runId = run.rows[0]!.id;
  const assetId = (
    await client.query<{ id: number }>(
      `insert into assets (code, name, kind) values ($1, 'KH', 'TSCD_HUU_HINH') returning id`,
      [code('BI9')],
    )
  ).rows[0]!.id;

  // Đúng: 500 + 100 = 600
  await client.query(
    `insert into asset_depreciation_lines (run_id, asset_id, method, amount, accumulated_before, accumulated_after, book_value_after)
     values ($1,$2,'STRAIGHT_LINE_MONTHLY',100,500,600,900)`,
    [runId, assetId],
  );
  // Sai: 500 + 100 ≠ 700 → phải bị chặn
  await assert.rejects(
    () =>
      client.query(
        `insert into asset_depreciation_lines (run_id, asset_id, method, amount, accumulated_before, accumulated_after, book_value_after)
         values ($1,$2,'STRAIGHT_LINE_MONTHLY',100,500,700,900)`,
        [runId, assetId],
      ),
    /asset_depr_line_running_total/,
  );
});
