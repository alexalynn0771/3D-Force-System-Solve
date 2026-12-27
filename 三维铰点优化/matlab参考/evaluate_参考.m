function [J, d] = evaluate(Mech, G, ref, cfg)
%OPT.EVALUATE  目标函数：可用工况内的最大归一化推力系数 + 约束罚项
%
%   J = max_{可用姿态 p, 油缸 c} ( k_c(p) / k_ref_c ) + 罚项
%   k = 1/eta 为所需推力系数，越小越好。
%
% "可用姿态" = 闭环有解 & 雅可比不奇异 & 三缸传动角均 >= 下限。
% 传动角过小的姿态视为机构无法在该处做功，不计入性能统计，但会限制可用率。

nP = numel(G.boom);
nC = numel(Mech.cyl);

K  = nan(nP, nC);
A  = nan(nP, nC);
Lc = nan(nP, nC);

qPrev = [];
fail  = 0;
for i = 1:nP
    q = mech.assemble(Mech, G.boom(i), G.beta(i), G.gamma(i), qPrev);
    if isempty(q)
        fail = fail + 1;
        continue;
    end
    qPrev = q;
    m = mech.metrics(Mech, q);
    if ~m.valid
        continue;
    end
    K(i,:)  = 1 ./ m.eta';
    A(i,:)  = m.ang';
    Lc(i,:) = m.Lc';
end

% ---- 可用姿态 ----
amin = cfg.opt.minTransAngle;
rowOK = all(isfinite(K), 2);
used  = rowOK & all(A >= amin, 2);
frac  = sum(used) / max(nP, 1);

if ~any(used)
    perf = 10;
else
    % p-范数软最大值：兼顾最差工况，又对任意单项改进有响应
    R  = K(used,:) ./ ref;
    pp = 4;
    perf = mean(R(:).^pp)^(1/pp);
end

% ---- 约束罚项 ----
vUse   = max(0, 0.6 - frac) / 0.6;                 % 可用率不足 60%

ll     = cfg.opt.linkLen;
dP2P1  = norm(mech.point(Mech,'link1','P2') - mech.point(Mech,'link1','P1'));
dP3P1  = norm(mech.point(Mech,'link1','P3') - mech.point(Mech,'link1','P1'));
dE     = norm(mech.point(Mech,'link2','E2') - mech.point(Mech,'link2','E1'));
dA4A5  = norm(mech.point(Mech,'arm','A4') - mech.point(Mech,'arm','A5'));
vLink  = sum(max(0, ll(1)-[dP2P1 dP3P1 dE dA4A5]))/ll(1) ...
       + sum(max(0, [dP2P1 dP3P1 dE dA4A5]-ll(2)))/ll(2);

% 行程上限（防止靠"加长油缸"换取传力比）
vStr = 0;
strokeNow = max(Lc,[],1) - min(Lc,[],1);
if isfield(cfg.opt,'strokeMax') && ~isempty(cfg.opt.strokeMax)
    sm = max(cfg.opt.strokeMax(:)', 1);
    vStr = sum(max(0, strokeNow - sm) ./ sm);
end

% 各缸传力比不得低于初始值（防止"牺牲一个缸换取另一个"）
vEta = 0;
if isfield(cfg.opt,'etaFloor') && ~isempty(cfg.opt.etaFloor)
    if any(used)
        eNow = 1 ./ max(K(used,:), [], 1);
    else
        eNow = nan(1, nC);
    end
    ef   = cfg.opt.etaFloor(:)';
    ok   = isfinite(eNow) & ef > 0;
    vEta = sum(max(0, ef(ok) - eNow(ok)) ./ ef(ok));
end

J = perf + 5*vUse + 5*vLink + 30*vStr + 10*vEta + 100*fail/max(nP,1);

d.K = K; d.A = A; d.Lc = Lc;
d.fail = fail; d.frac = frac; d.used = used;
d.perf = perf; d.vUse = vUse; d.vLink = vLink; d.vStr = vStr;
Ku = K; Ku(~used,:) = NaN;              % 仅统计可用姿态
d.etaMin = 1 ./ max(Ku, [], 1);
Au = A; Au(~used,:) = NaN;
d.angMin = min(Au, [], 1);
d.stroke = max(Lc,[],1) - min(Lc,[],1);
end
