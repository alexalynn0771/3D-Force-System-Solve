function [x, f, hist, nev] = psearch(fun, x0, lb, ub, step, relTol, maxEval, verbose)
%OPT.PSEARCH  简易模式搜索（compass search），不依赖任何工具箱
%
% 逐变量试探 ±step，接受改进；无改进则步长减半；相对步长小于 relTol 停止。
% 目标含 max/min 不可微时比梯度法稳健。

if nargin < 7 || isempty(maxEval), maxEval = 5000; end
if nargin < 8, verbose = false; end

x    = x0(:);
lb   = lb(:); ub = ub(:);
rng  = max(ub - lb, 1e-9);
step = min(step(:), rng);
f    = fun(x);
nev  = 1;
hist = f;

while max(step ./ rng) > relTol && nev < maxEval
    improved = false;
    for i = 1:numel(x)
        for sgn = [1 -1]
            xt = x;
            xt(i) = min(ub(i), max(lb(i), x(i) + sgn*step(i)));
            if xt(i) == x(i), continue; end
            ft = fun(xt);
            nev = nev + 1;
            if ft < f - 1e-12
                x = xt; f = ft; improved = true;
                hist(end+1) = f; %#ok<AGROW>
                break;
            end
            if nev >= maxEval, break; end
        end
        if nev >= maxEval, break; end
    end
    if ~improved
        step = step * 0.5;
    end
    if verbose
        fprintf('    nev=%5d  J=%.4f  relstep=%.4f\n', nev, f, max(step./rng));
    end
end
end
