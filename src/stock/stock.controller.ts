import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { Actor, Perm, actorIdOf, hasPermission, parseWith } from '../common/utils/garage-adapter.js';
import type { ActorLike } from '../common/utils/garage-adapter.js';
import {
  AdjustmentDto,
  BalanceQuery,
  ClosePeriodDto,
  LowStockQuery,
  MovementQuery,
  OpeningBalanceDto,
  SnapshotQuery,
  adjustmentSchema,
  balanceQuerySchema,
  closePeriodSchema,
  lowStockQuerySchema,
  movementQuerySchema,
  openingBalanceSchema,
  snapshotQuerySchema,
} from './dto/stock.dto.js';
import { StockSnapshotService } from './stock-snapshot.service.js';
import { StockService } from './stock.service.js';

const COST_PERMISSION = 'part_cost:read';

/** Buang field harga/nilai bila pengguna tidak memiliki part_cost:read. */
function strip<T extends Record<string, unknown>>(row: T, fields: string[], allowed: boolean): T {
  if (allowed) return row;
  const copy: Record<string, unknown> = { ...row };
  for (const f of fields) delete copy[f];
  return copy as T;
}

@Controller('stock')
export class StockController {
  constructor(
    private readonly stock: StockService,
    private readonly snapshots: StockSnapshotService,
  ) {}

  @Get('balances')
  @Perm('stock:read')
  async balances(@Actor() user: ActorLike, @Query() query: unknown) {
    const r = await this.stock.balances(parseWith<BalanceQuery>(balanceQuerySchema, query));
    const ok = hasPermission(user, COST_PERMISSION);
    return { ...r, items: r.items.map((i: any) => strip(i, ['avgCost', 'stockValue'], ok)) };
  }

  @Get('low-stock')
  @Perm('stock:read')
  async lowStock(@Actor() user: ActorLike, @Query() query: unknown) {
    const r = await this.stock.lowStock(parseWith<LowStockQuery>(lowStockQuerySchema, query));
    const ok = hasPermission(user, COST_PERMISSION);
    return { ...r, items: r.items.map((i: any) => strip(i, ['avgCost'], ok)) };
  }

  @Get('movements')
  @Perm('stock:read')
  async movements(@Actor() user: ActorLike, @Query() query: unknown) {
    const r = await this.stock.movements(parseWith<MovementQuery>(movementQuerySchema, query));
    const ok = hasPermission(user, COST_PERMISSION);
    return { ...r, items: r.items.map((i: any) => strip(i, ['unitCost', 'totalCost', 'avgCostAfter'], ok)) };
  }

  @Post('opening-balance')
  @HttpCode(201)
  @Perm('stock:adjust', COST_PERMISSION) // saldo awal memuat harga: hanya yang boleh melihat/mengelola biaya
  openingBalance(@Actor() user: ActorLike, @Body() body: unknown) {
    return this.stock.openingBalance(actorIdOf(user), parseWith<OpeningBalanceDto>(openingBalanceSchema, body));
  }

  @Post('adjustments')
  @HttpCode(201)
  @Perm('stock:adjust')
  async adjustment(@Actor() user: ActorLike, @Body() body: unknown) {
    const m = await this.stock.manualAdjustment(actorIdOf(user), parseWith<AdjustmentDto>(adjustmentSchema, body));
    return strip(m as any, ['unitCost', 'totalCost', 'avgCostAfter'], hasPermission(user, COST_PERMISSION));
  }

  @Post('snapshots/close')
  @HttpCode(201)
  @Perm('stock_snapshot:close')
  closePeriod(@Body() body: unknown) {
    return this.snapshots.closePeriod(parseWith<ClosePeriodDto>(closePeriodSchema, body));
  }

  @Get('snapshots')
  @Perm('stock:read')
  async snapshotList(@Actor() user: ActorLike, @Query() query: unknown) {
    const r = await this.snapshots.list(parseWith<SnapshotQuery>(snapshotQuerySchema, query));
    const ok = hasPermission(user, COST_PERMISSION);
    return { ...r, items: r.items.map((i: any) => strip(i, ['closingAvgCost', 'closingValue'], ok)) };
  }
}